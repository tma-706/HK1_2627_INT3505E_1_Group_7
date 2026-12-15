import type { PoolClient } from 'pg';
import sharp from 'sharp';
import { isWithinRadius } from '@lost-found/post-rules/geo';
import type { PostStorage } from '../posts/post-photos.js';
import type { SemanticScores } from './siglip.js';

type Context = {
  latitude: number | null;
  longitude: number | null;
  radius: number | null;
  occurredAt: Date;
  occurredUntil: Date | null;
  photoKeys: string[];
};
export type MatchingContext = Map<string, Context>;
export type MatchingStorage = Pick<PostStorage, 'readAvatar'>;
const dayMs = 24 * 60 * 60 * 1000;
const maxImageBytes = 20 * 1024;
const minImagePairScore = 0.70;
const strongCrossModalDisagreement = -0.95;

export async function readMatchingContext(client: PoolClient, accountId: string, lostId: string,
  foundIds: string[], includePhotos: boolean): Promise<MatchingContext> {
  const { rows } = await client.query<Context & { postId: string }>(`
    SELECT p.post_id AS "postId", p.occurred_at AS "occurredAt", p.occurred_until AS "occurredUntil",
      l.latitude, l.longitude, l.radius_m AS radius,
      ARRAY(SELECT image.rendition_key FROM public.published_post_photos image
        WHERE $4 AND image.post_id = p.post_id ORDER BY image.position) AS "photoKeys"
    FROM public.posts p LEFT JOIN public.published_post_locations l USING (post_id)
    WHERE p.status = 'open' AND p.visibility = 'visible'
      AND ((p.type = 'lost' AND p.post_id = $2 AND p.author_account_id = $1)
        OR (p.type = 'found' AND p.post_id = ANY($3::text[])))`, [accountId, lostId, foundIds, includePhotos]);
  return new Map(rows.map(({ postId, ...context }) => [postId, context]));
}

export async function readMatchingImages(context: MatchingContext, storage?: MatchingStorage) {
  const images = new Map<string, string>();
  if (!storage) return images;
  const media = storage;
  const queue = [...context].filter(([, row]) => row.photoKeys.length > 0);
  if (!queue.length) return images;
  const deadline = AbortSignal.timeout(3500);
  async function readNext() {
    while (!deadline.aborted) {
      const next = queue.shift();
      if (!next) return;
      const [postId, { photoKeys }] = next;
      for (const key of photoKeys) {
        if (deadline.aborted) return;
        try {
          const bytes = await media.readAvatar(key);
          if (!bytes || deadline.aborted) continue;
          const image = await sharp(bytes, { limitInputPixels: 16_000_000 }).rotate()
            .resize(224, 224, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
          if (!deadline.aborted && image.length <= maxImageBytes) {
            images.set(postId, image.toString('base64'));
            break;
          }
        } catch {
          // Try the next published rendition.
        }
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

export function matchingContextScores(lost: Context, found: Context) {
  const location = spatialScore(lost, found);
  const gap = Math.max(+lost.occurredAt - +found.occurredAt, +found.occurredAt - +(lost.occurredUntil ?? lost.occurredAt), 0);
  const time = 2 / (1 + gap / dayMs) - 1;
  return { location, time };
}

export function contextualScore({ titleScore, textScore, imagePairScore, crossModalScore }: SemanticScores,
  lost?: Context, found?: Context) {
  // A near-identical image can be an illustration reused for different objects.
  const useImagePair = imagePairScore != null && imagePairScore >= minImagePairScore
    && (crossModalScore == null || crossModalScore > strongCrossModalDisagreement);
  const visual = useImagePair ? imagePairScore : crossModalScore;
  if (visual == null) return;
  // With one photo, keep the signed cross-modal score as the only visual evidence.
  const image = !useImagePair && imagePairScore != null ? (visual + 1) / 2 : visual;
  const imageWeight = useImagePair ? 35 : 5;
  const textWeight = useImagePair ? 30 : 60;
  const text = titleScore == null ? textScore : (2 * titleScore + textScore) / 3;
  let total = imageWeight * image + textWeight * text;
  let weight = imageWeight + textWeight;
  if (!lost || !found) return total / weight;
  const { location, time } = matchingContextScores(lost, found);
  total += 15 * time;
  weight += 15;
  if (location !== undefined) {
    total += 20 * location;
    weight += 20;
  }
  return Math.max(-1, Math.min(1, total / weight));
}
