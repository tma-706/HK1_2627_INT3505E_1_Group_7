import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import sharp from 'sharp';
import { formats } from '../profile/media.js';
import { draftPhotoKey, type Region } from './draft-images.js';
import type { PostStorage } from './post-photos.js';

type Job = {
  upload_id: string; content_type: keyof typeof formats; size_bytes: number; sha256: string;
  source_version: string; regions: Region[] | null; attempts: number; post_type: 'lost' | 'found';
};
export type ImageRedactionDetector = (image: Buffer) => Promise<Region[] | null>;
const entireImage = { x: 0, y: 0, width: 1, height: 1 };
const covers = (mask: Region, required: Region) => mask.x <= required.x && mask.y <= required.y &&
  mask.x + mask.width >= required.x + required.width && mask.y + mask.height >= required.y + required.height;

// The local clue reviewer reads only the final rendition, including its masks.
async function photoClues(bytes: Buffer) {
  const { dominant: { r, g, b } } = await sharp(bytes).stats();
  if (r > g + 45 && r > b + 45) return ['đỏ'];
  if (Math.max(g, b) > r + 45 && Math.max(g, b) > 85) return ['xanh'];
  if (r > b + 45 && g > b + 45) return ['vàng'];
  return [];
}

export function createDraftImageWorker(db: Pool, storage: PostStorage, detect: ImageRedactionDetector = async () => null) {
  return async () => {
    const lease = randomUUID();
    const { rows: [job] } = await db.query<Job>(`
      WITH due AS (
        SELECT upload_id FROM public.draft_photo_uploads WHERE status = 'processing'
          AND next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())
        ORDER BY next_attempt_at, upload_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE public.draft_photo_uploads u SET lease_id = $1, lease_until = now() + interval '30 seconds',
        attempts = attempts + 1 FROM due WHERE u.upload_id = due.upload_id
      RETURNING u.upload_id, u.content_type, u.size_bytes, u.sha256, u.source_version, u.regions, u.attempts,
        (SELECT policy.post_type FROM public.draft_photo_processing_policy policy
          WHERE policy.upload_id = u.upload_id) AS post_type`, [lease]);
    if (!job) return 'idle';
    const finish = async (status: string, mode: string | null, failure: string | null, key?: string, clues?: string[]) => {
      const result = await db.query(`UPDATE public.draft_photo_uploads SET status = $3, redaction_mode = $4, failure_code = $5,
        rendition_key = $6, public_clues = $7, lease_id = NULL, lease_until = NULL, updated_at = now()
        WHERE upload_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
        [job.upload_id, lease, status, mode, failure, key ?? null, clues ?? null]);
      if (result.rowCount === 1) return status;
      if (key) await storage.removeVersions(key, true);
      return 'lease_lost';
    };
    if (job.attempts > 4) return finish('failed', null, 'PROCESSING_UNAVAILABLE');
    try {
      const source = await storage.readSource({ ...job, object_key: draftPhotoKey(job.upload_id) }, job.source_version);
      if (!source) return finish('rejected', null, 'CHECKSUM_MISMATCH');
      let image: { data: Buffer; info: { width: number; height: number } };
      try {
        const input = sharp(source, { limitInputPixels: 16_000_000, failOn: 'warning' });
        const meta = await input.metadata();
        if (meta.format !== formats[job.content_type] || (meta.pages ?? 1) > 1) throw new Error('Unsupported image');
        image = await input.autoOrient().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
          .webp().toBuffer({ resolveWithObject: true });
      } catch {
        return finish('rejected', null, 'INVALID_IMAGE');
      }
      const key = `renditions/posts/${job.upload_id}/${lease}.webp`;
      if (job.post_type === 'lost') {
        await storage.writeAvatar(key, image.data);
        return finish('ready', null, null, key, []);
      }
      // An unavailable detector cannot vouch for a visible pixel. A full manually
      // applied mask is the only local fallback that provides that guarantee.
      const detected = await detect(image.data).catch(() => null);
      const masks = job.regions ?? detected;
      if (!masks || !(detected ?? [entireImage]).every(required => masks.some(mask => covers(mask, required)))) {
        return finish('awaitingRedaction', 'manualRequired', 'REDACTION_REQUIRED');
      }
      const { width, height } = image.info;
      const overlays = masks.map(mask => {
        const left = Math.floor(mask.x * width), top = Math.floor(mask.y * height);
        return { left, top, input: { create: { width: Math.ceil((mask.x + mask.width) * width) - left,
          height: Math.ceil((mask.y + mask.height) * height) - top, channels: 3 as const, background: '#121826' } } };
      });
      const safe = overlays.length ? await sharp(image.data).composite(overlays).webp().toBuffer() : image.data;
      const clues = masks.some(mask => covers(mask, entireImage)) ? [] : await photoClues(safe);
      await storage.writeAvatar(key, safe);
      return finish('ready', job.regions ? 'manual' : 'assisted', null, key, clues);
    } catch {
      if (job.attempts >= 4) return finish('failed', null, 'PROCESSING_UNAVAILABLE');
      const result = await db.query(`UPDATE public.draft_photo_uploads SET lease_id = NULL, lease_until = NULL,
        next_attempt_at = now() + $3 * interval '1 second'
        WHERE upload_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
      [job.upload_id, lease, 2 ** job.attempts]);
      return result.rowCount === 1 ? 'retry' : 'lease_lost';
    }
  };
}
