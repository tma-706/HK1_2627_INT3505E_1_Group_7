import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import sharp from 'sharp';
import { formats } from '../media/image-formats.js';
import { draftPhotoKey } from './draft-images.js';
import type { PostStorage } from './post-photos.js';

type Job = {
  upload_id: string; content_type: keyof typeof formats; size_bytes: number; sha256: string;
  source_version: string; attempts: number; post_type: 'lost' | 'found';
};
// The clue reviewer reads only the final rendition.
async function photoClues(bytes: Buffer) {
  const { dominant: { r, g, b } } = await sharp(bytes).stats();
  if (r > g + 45 && r > b + 45) return ['đỏ'];
  if (Math.max(g, b) > r + 45 && Math.max(g, b) > 85) return ['xanh'];
  if (r > b + 45 && g > b + 45) return ['vàng'];
  return [];
}

export function createDraftImageWorker(db: Pool, storage: PostStorage) {
  return async () => {
    const lease = randomUUID();
    const { rows: [job] } = await db.query<Job>(`
      WITH due AS (
        SELECT upload_id FROM public.draft_photo_uploads WHERE status = 'processing'
          AND next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())
        ORDER BY next_attempt_at, upload_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE public.draft_photo_uploads u SET lease_id = $1, lease_until = now() + interval '30 seconds',
        attempts = attempts + 1 FROM due WHERE u.upload_id = due.upload_id
      RETURNING u.upload_id, u.content_type, u.size_bytes, u.sha256, u.source_version, u.attempts,
        (SELECT policy.post_type FROM public.draft_photo_processing_policy policy
          WHERE policy.upload_id = u.upload_id) AS post_type`, [lease]);
    if (!job) return 'idle';
    const finish = (status: string, failure: string | null, key?: string, clues?: string[]) =>
      db.query(`UPDATE public.draft_photo_uploads SET status = $3, failure_code = $4, rendition_key = $5,
        public_clues = $6, lease_id = NULL, lease_until = NULL, updated_at = now() WHERE upload_id = $1 AND lease_id = $2`,
        [job.upload_id, lease, status, failure, key ?? null, clues ?? null]);
    if (job.attempts > 4) {
      await finish('failed', 'PROCESSING_UNAVAILABLE');
      return 'failed';
    }
    try {
      const source = await storage.readSource({ ...job, object_key: draftPhotoKey(job.upload_id) }, job.source_version);
      if (!source) {
        await finish('rejected', 'CHECKSUM_MISMATCH');
        return 'rejected';
      }
      let image: Buffer;
      try {
        const input = sharp(source, { limitInputPixels: 16_000_000, failOn: 'warning' });
        const meta = await input.metadata();
        if (meta.format !== formats[job.content_type] || (meta.pages ?? 1) > 1) throw new Error('Unsupported image');
        image = await input.autoOrient().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
          .webp().toBuffer();
      } catch {
        await finish('rejected', 'INVALID_IMAGE');
        return 'rejected';
      }
      const key = `renditions/posts/${job.upload_id}/${lease}.webp`;
      const clues = job.post_type === 'found' ? await photoClues(image) : [];
      await storage.writeAvatar(key, image);
      await finish('ready', null, key, clues);
      return 'ready';
    } catch {
      if (job.attempts >= 4) {
        await finish('failed', 'PROCESSING_UNAVAILABLE');
        return 'failed';
      }
      await db.query(`UPDATE public.draft_photo_uploads SET lease_id = NULL, lease_until = NULL,
        next_attempt_at = now() + $3 * interval '1 second' WHERE upload_id = $1 AND lease_id = $2`,
        [job.upload_id, lease, 2 ** job.attempts]);
      return 'retry';
    }
  };
}

export function createDraftUploadCleanup(db: Pool, storage: PostStorage, retentionHours: number) {
  return async () => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [candidate] } = await client.query<{ upload_id: string }>(`
        SELECT upload_id FROM public.draft_photo_uploads
        WHERE status IN ('pendingUpload', 'ready', 'rejected', 'failed', 'expired') AND cleaned_at IS NULL
          AND confirmation_expires_at <= now() - $1 * interval '1 hour'
          AND upload_expires_at <= now() - $1 * interval '1 hour'
          AND updated_at <= now() - $1 * interval '1 hour'
        ORDER BY confirmation_expires_at, upload_id LIMIT 1 FOR UPDATE SKIP LOCKED`, [retentionHours]);
      if (candidate) {
        // Still hold the row lock used by confirmation. Keep the grant for status and idempotency.
        await storage.removeVersions(draftPhotoKey(candidate.upload_id), true);
        await client.query('UPDATE public.draft_photo_uploads SET cleaned_at = now() WHERE upload_id = $1',
          [candidate.upload_id]);
      }
      await client.query('COMMIT');
      return candidate ? 'cleaned' : 'idle';
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };
}
