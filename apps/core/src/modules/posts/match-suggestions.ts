import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import sharp from 'sharp';
import { isWithinRadius } from '@lost-found/post-rules/geo';
import { maskText } from '@lost-found/post-rules/text';
import type { IdentityService } from '../identity/service.js';
import { api, bearer, invalidPathParameter, problem, sessionProblem } from '../http.js';
import { publicCondition } from './feed.js';
import type { PostStorage } from './post-photos.js';

const galleryLimit = 200;
const suggestionLimit = 10;
const maxImageBytes = 20 * 1024;
const modelWeight = 0.70;
const spatialWeight = 0.15;
const temporalWeight = 0.15;
const dayMs = 24 * 60 * 60 * 1000;
type PostText = { title: string; description: string };
type MatchingInput = PostText & { imageBase64?: string };
type Candidate = MatchingInput & { postId: string };
type Score = { candidatePostId: string; score: number; titleScore?: number; textScore?: number; imageScore?: number };
type PostContext = {
  occurredAt: Date;
  occurredUntil: Date | null;
  latitude: number | null;
  longitude: number | null;
  radiusM: number | null;
};
type LocatedPost = PostText & PostContext;
type FoundPost = LocatedPost & { postId: string; areaId: string };
type Rank = (query: MatchingInput, candidates: Candidate[]) => Promise<Score[]>;
type ImageStorage = Pick<PostStorage, 'readAvatar'>;

export function createMatchingProvider(origin: string, token: string): Rank {
  const service = new URL(origin);
  const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(service.hostname);
  if ((service.protocol !== 'https:' && !(local && service.protocol === 'http:'))
    || service.href !== service.origin + '/' || !/^[A-Za-z0-9_-]{32,}$/.test(token)) {
    throw new Error('Matching requires a service origin and a URL-safe service token of at least 32 characters.');
  }
  return async (query, candidates) => {
    const response = await fetch(new URL('/rank', service), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, candidates }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error('Matching service request failed');
    const result = await response.json() as { items?: unknown } | null;
    if (!Array.isArray(result?.items)) throw new Error('Invalid matching service response');
    return result.items;
  };
}

async function readPhotoKeys(client: PoolClient, accountId: string, lostId: string, foundIds: string[]) {
  const { rows } = await client.query<{ postId: string; key: string }>(`
    SELECT DISTINCT ON (photo.post_id) photo.post_id AS "postId", photo.rendition_key AS key
    FROM (
      SELECT photo.post_id, photo.rendition_key, photo.position
      FROM public.published_post_photos photo JOIN public.posts post USING (post_id)
      WHERE photo.post_id = $1 AND post.author_account_id = $2 AND post.type = 'lost'
        AND post.status = 'open' AND post.visibility = 'visible'
      UNION ALL
      SELECT post_id, rendition_key, position FROM public.public_post_renditions
      WHERE post_id = ANY($3::text[])
    ) photo ORDER BY photo.post_id, photo.position
  `, [lostId, accountId, foundIds]);
  const keys = new Map(rows.map(row => [row.postId, row.key]));
  return new Map([lostId, ...foundIds].flatMap(id => {
    const key = keys.get(id);
    return key === undefined ? [] : [[id, key]];
  }));
}

async function matchingImages(storage: ImageStorage, photoKeys: Map<string, string>) {
  const deadline = AbortSignal.timeout(3500);
  const queue = Array.from(photoKeys);
  const images = new Map<string, string>();
  async function readNext() {
    while (!deadline.aborted) {
      const photo = queue.shift();
      if (!photo) return;
      const [id, key] = photo;
      try {
        const bytes = await storage.readAvatar(key);
        if (!bytes || deadline.aborted) continue;
        const image = await sharp(bytes, { limitInputPixels: 16_000_000 }).rotate()
          .resize(224, 224, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
        if (!deadline.aborted && image.length <= maxImageBytes) images.set(id, image.toString('base64'));
      } catch {
        // An unavailable rendition leaves the description eligible for matching.
      }
    }
  }
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(queue.length, 8) }, readNext)),
    new Promise<void>(resolve => deadline.addEventListener('abort', () => resolve(), { once: true })),
  ]);
  return images;
}

const validScore = (score: number) => Number.isFinite(score) && score >= -1 && score <= 1;
const maskedText = (post: PostText): PostText => ({ title: maskText(post.title), description: maskText(post.description) });

function sameMatchingFields(before: LocatedPost, after: LocatedPost) {
  return before.title === after.title && before.description === after.description
    && +before.occurredAt === +after.occurredAt
    && (before.occurredUntil === null ? null : +before.occurredUntil) === (after.occurredUntil === null ? null : +after.occurredUntil)
    && before.latitude === after.latitude && before.longitude === after.longitude && before.radiusM === after.radiusM;
}

function spatialScore(lost: PostContext, found: PostContext) {
  const { latitude, longitude, radiusM } = lost;
  if (latitude === null || longitude === null || radiusM === null
    || found.latitude === null || found.longitude === null) return;
  const center = { latitude, longitude };
  const point = { latitude: found.latitude, longitude: found.longitude };
  // Use bands based on the Lost radius so the score does not report an exact distance.
  if (isWithinRadius(center, point, radiusM)) return 1;
  if (isWithinRadius(center, point, 2 * radiusM)) return 0;
  if (isWithinRadius(center, point, 3 * radiusM)) return -0.5;
  return -1;
}

function temporalScore(lost: PostContext, found: PostContext) {
  const start = +lost.occurredAt;
  const end = +(lost.occurredUntil ?? lost.occurredAt);
  const foundAt = +found.occurredAt;
  if (![start, end, foundAt].every(Number.isFinite)) return;
  const gap = Math.max(start - foundAt, foundAt - end, 0);
  return 2 / (1 + gap / dayMs) - 1;
}

function matchingScore(modelScore: number, lost: PostContext, found: PostContext) {
  const spatial = spatialScore(lost, found);
  const temporal = temporalScore(lost, found);
  const totalWeight = modelWeight + (spatial === undefined ? 0 : spatialWeight)
    + (temporal === undefined ? 0 : temporalWeight);
  return Math.max(-1, Math.min(1, (modelWeight * modelScore + spatialWeight * (spatial ?? 0)
    + temporalWeight * (temporal ?? 0)) / totalWeight));
}

const contextColumns = `post.occurred_at AS "occurredAt", post.occurred_until AS "occurredUntil",
  location.latitude, location.longitude, location.radius_m AS "radiusM"`;
const postWithLocation = `FROM public.posts post LEFT JOIN public.published_post_locations location USING (post_id)`;

async function ownOpenLost(client: PoolClient, accountId: string, postId: string) {
  const { rows } = await client.query<LocatedPost>(`
    SELECT post.title, post.description, ${contextColumns} ${postWithLocation}
    WHERE post.post_id = $1 AND author_account_id = $2 AND type = 'lost'
      AND status = 'open' AND visibility = 'visible'
  `, [postId, accountId]);
  return rows[0];
}

export async function registerMatchSuggestions(app: FastifyInstance, identity: IdentityService,
  rank: Rank | undefined, storage?: ImageStorage) {
  app.get<{ Params: { postId: string } }>(`${api}/me/posts/:postId/match-suggestions`, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { postId } = request.params;
    if (invalidPathParameter(request.params)) return problem(reply, 400);
    const token = bearer(request.headers.authorization);
    try {
      const source = await identity.withSession(token, false, async (client, account) => {
        const lost = await ownOpenLost(client, account.account_id, postId);
        if (!lost || !rank) return { lost, candidates: [], photoKeys: new Map<string, string>() };
        const { rows } = await client.query<FoundPost>(`
          SELECT post.post_id AS "postId", post.title, post.description, post.area_id AS "areaId", ${contextColumns}
          ${postWithLocation}
          WHERE ${publicCondition} ORDER BY published_at DESC, post.post_id DESC LIMIT $1
        `, [galleryLimit + 1]);
        const photoKeys = storage && rows.length > 0 && rows.length <= galleryLimit
          ? await readPhotoKeys(client, account.account_id, postId, rows.map(row => row.postId))
          : new Map<string, string>();
        return { lost, candidates: rows, photoKeys };
      });
      if (source.status !== 'allowed') return sessionProblem(reply, source.status);
      const { lost, candidates, photoKeys } = source.value;
      if (!lost) return problem(reply, 404);
      if (!rank || candidates.length > galleryLimit) return problem(reply, 503);
      if (candidates.length === 0) return { items: [] };

      const snapshots = new Map(candidates.map(candidate => [candidate.postId, candidate]));
      const images = storage && photoKeys.size ? await matchingImages(storage, photoKeys) : new Map<string, string>();
      const scores = await rank({ ...maskedText(lost), imageBase64: images.get(postId) }, candidates.map(candidate => ({
        postId: candidate.postId, ...maskedText(candidate),
        ...(images.has(candidate.postId) && { imageBase64: images.get(candidate.postId) }),
      })));
      const seen = new Set<string>();
      if (scores.length !== candidates.length || scores.some(item => {
        if (!item || !snapshots.has(item.candidatePostId) || seen.has(item.candidatePostId)
          || !validScore(item.score)
          || [item.titleScore, item.textScore, item.imageScore].some(value => value !== undefined && !validScore(value))
          || (item.textScore === undefined && (item.titleScore !== undefined || item.imageScore !== undefined))) return true;
        seen.add(item.candidatePostId);
        return false;
      })) throw new Error('Invalid candidate score set');

      const refreshed = await identity.withSession(token, false, async (client, account) => {
        const current = await ownOpenLost(client, account.account_id, postId);
        if (!current) return { status: 404 } as const;
        if (!sameMatchingFields(lost, current)) return { status: 409 } as const;
        const scoredWithPhotos = scores.filter(item => item.imageScore !== undefined && images.has(item.candidatePostId))
          .map(item => item.candidatePostId);
        const usedLostPhoto = images.has(postId) && scores.some(item => item.imageScore !== undefined);
        const currentPhotos = usedLostPhoto || scoredWithPhotos.length
          ? await readPhotoKeys(client, account.account_id, postId, scoredWithPhotos) : new Map<string, string>();
        if (usedLostPhoto && currentPhotos.get(postId) !== photoKeys.get(postId)) return { status: 409 } as const;
        const { rows } = await client.query<FoundPost>(`
          SELECT post.post_id AS "postId", post.title, post.description, post.area_id AS "areaId", ${contextColumns}
          ${postWithLocation} WHERE ${publicCondition} AND post.post_id = ANY($1::text[])
        `, [scores.map(item => item.candidatePostId)]);
        const foundById = new Map(rows.map(row => [row.postId, row]));
        const items = scores
          .flatMap(item => {
            const found = foundById.get(item.candidatePostId);
            const snapshot = snapshots.get(item.candidatePostId);
            if (!found || !snapshot || !sameMatchingFields(snapshot, found)
              || (item.imageScore !== undefined && images.has(item.candidatePostId)
                && currentPhotos.get(item.candidatePostId) !== photoKeys.get(item.candidatePostId))) return [];
            const { title, description, areaId, occurredAt } = found;
            return [{ candidatePostId: item.candidatePostId, score: matchingScore(item.score, lost, found), title, description, areaId, occurredAt }];
          })
          .sort((left, right) => right.score - left.score || (left.candidatePostId < right.candidatePostId ? -1 : 1))
          .slice(0, suggestionLimit);
        return { items };
      });
      if (refreshed.status !== 'allowed') return sessionProblem(reply, refreshed.status);
      if ('status' in refreshed.value) return problem(reply, refreshed.value.status!);
      return refreshed.value;
    } catch {
      request.log.warn('Match suggestions did not complete');
      return problem(reply, 503);
    }
  });
}
