import type { PoolClient } from 'pg';
import sharp from 'sharp';
import { isWithinRadius } from '@lost-found/post-rules/geo';
import type { PostStorage } from '../posts/post-photos.js';

type Context = {
  latitude: number | null;
  longitude: number | null;
  radius: number | null;
  occurredAt: Date;
  occurredUntil: Date | null;
  photoKey: string | null;
};
export type MatchingContext = Map<string, Context>;
export type MatchingStorage = Pick<PostStorage, 'readAvatar'>;
const dayMs = 24 * 60 * 60 * 1000;
const maxImageBytes = 20 * 1024;

export async function readMatchingContext(client: PoolClient, accountId: string, lostId: string,
  foundIds: string[], includePhotos: boolean): Promise<MatchingContext> {
  const { rows } = await client.query<Context & { postId: string }>(`
    SELECT p.post_id AS "postId", p.occurred_at AS "occurredAt", p.occurred_until AS "occurredUntil",
      l.latitude, l.longitude, l.radius_m AS radius, photo.rendition_key AS "photoKey"
    FROM public.posts p LEFT JOIN public.published_post_locations l USING (post_id)
    LEFT JOIN LATERAL (
      SELECT image.rendition_key FROM public.published_post_photos image
      WHERE $4 AND image.post_id = p.post_id
      ORDER BY image.position LIMIT 1
    ) photo ON true
    WHERE p.status = 'open' AND p.visibility = 'visible'
      AND ((p.type = 'lost' AND p.post_id = $2 AND p.author_account_id = $1)
        OR (p.type = 'found' AND p.post_id = ANY($3::text[])))`, [accountId, lostId, foundIds, includePhotos]);
  return new Map(rows.map(({ postId, ...context }) => [postId, context]));
}

export async function readMatchingImages(context: MatchingContext, storage?: MatchingStorage) {
  const images = new Map<string, string>();
  if (!storage) return images;
  const media = storage;
  const queue = [...context].flatMap(([postId, row]) => row.photoKey ? [{ postId, key: row.photoKey }] : []);
  if (!queue.length) return images;
  const deadline = AbortSignal.timeout(3500);
  async function readNext() {
    while (!deadline.aborted) {
      const item = queue.shift();
      if (!item) return;
      try {
        const bytes = await media.readAvatar(item.key);
        if (!bytes || deadline.aborted) continue;
        const image = await sharp(bytes, { limitInputPixels: 16_000_000 }).rotate()
          .resize(224, 224, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
        if (!deadline.aborted && image.length <= maxImageBytes) images.set(item.postId, image.toString('base64'));
      } catch {
        // A missing rendition leaves the post eligible for text matching.
      }
    }
  }
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(queue.length, 8) }, readNext)),
    new Promise<void>(resolve => deadline.addEventListener('abort', () => resolve(), { once: true })),
  ]);
  return images;
}

function spatialScore(lost: Context, found: Context) {
  const { latitude, longitude, radius } = lost;
  if (latitude === null || longitude === null || radius === null
    || found.latitude === null || found.longitude === null) return;
  const center = { latitude, longitude };
  const point = { latitude: found.latitude, longitude: found.longitude };
  if (isWithinRadius(center, point, radius)) return 1;
  if (isWithinRadius(center, point, 2 * radius)) return 0;
  if (isWithinRadius(center, point, 3 * radius)) return -0.5;
  return -1;
}

export function contextualScore(score: number, lost?: Context, found?: Context) {
  if (!lost || !found) return score;
  const space = spatialScore(lost, found);
  const gap = Math.max(+lost.occurredAt - +found.occurredAt, +found.occurredAt - +(lost.occurredUntil ?? lost.occurredAt), 0);
  const time = 2 / (1 + gap / dayMs) - 1;
  const weight = 0.85 + (space === undefined ? 0 : 0.15);
  return Math.max(-1, Math.min(1, (0.70 * score + 0.15 * time + 0.15 * (space ?? 0)) / weight));
}
