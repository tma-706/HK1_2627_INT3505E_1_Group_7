import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import sharp from 'sharp';
import type { PostStorage } from '../posts/post-photos.js';
import type { DocumentProcessor } from './providers.js';
import { documentPolicyVersion } from './providers.js';
import { draftPhotoKey } from '../posts/draft-images.js';

export function createDocumentWorker(db: Pool, storage: PostStorage, provider: DocumentProcessor) {
  return async () => {
    const lease = randomUUID();
    const { rows: [job] } = await db.query<{ job_id: string; upload_id: string; source_version: string; attempts: number;
      content_type: string; size_bytes: number; sha256: string }>(`WITH due AS (
      SELECT job_id FROM public.document_processing_jobs WHERE status IN ('queued', 'processing') AND policy_version = $2
      AND next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())
      ORDER BY next_attempt_at, job_id LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE public.document_processing_jobs j SET status = 'processing', lease_id = $1,
      lease_until = now() + interval '120 seconds', attempts = attempts + 1, updated_at = now()
      FROM due, public.document_processing_sources s WHERE j.job_id = due.job_id AND s.upload_id = j.upload_id
        AND s.source_version = j.source_version
      RETURNING j.job_id, j.upload_id, j.source_version, j.attempts, s.content_type, s.size_bytes, s.sha256`, [lease, documentPolicyVersion]);
    if (!job) return 'idle';
    try {
      if (job.attempts > 4) throw new Error('Attempts exhausted');
      const source = await storage.readSource({ ...job, object_key: draftPhotoKey(job.upload_id) }, job.source_version);
      if (!source) throw new Error('Source unavailable');
      const result = await provider.analyse(source);
      const blocked = result.metadata.publication_status === 'blocked' || result.metadata.blocking_reasons.length > 0;
      let key: string | null = null;
      if (!blocked) {
        const bytes = Buffer.from(result.redactedImageBase64, 'base64');
        const image = await sharp(bytes, { limitInputPixels: 16_000_000 }).webp({ quality: 95 }).toBuffer();
        if (image.length > 2_000_000) throw new Error('Rendition too large');
        key = `renditions/posts/${job.upload_id}/document-${job.job_id}-${lease}.webp`;
        await storage.writeAvatar(key, image);
      }
      const updated = await db.query(`UPDATE public.document_processing_jobs SET status = $3, rendition_key = $4,
        ocr_private = $5, review_reasons = $6, lease_id = NULL, lease_until = NULL, updated_at = now()
        WHERE job_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
      [job.job_id, lease, blocked ? 'blocked' : 'needsReview', key, JSON.stringify(result.metadata), result.metadata.review_reasons]);
      if (!updated.rowCount) {
        if (key) await storage.removeVersions(key, true);
        return 'stale';
      }
      return blocked ? 'blocked' : 'needsReview';
    } catch {
      const updated = await db.query(`UPDATE public.document_processing_jobs SET status = $3,
        next_attempt_at = now() + $4 * interval '1 second', lease_id = NULL, lease_until = NULL, updated_at = now()
        WHERE job_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`, [job.job_id, lease, job.attempts >= 4 ? 'failed' : 'queued', 2 ** job.attempts]);
      return !updated.rowCount ? 'stale' : job.attempts >= 4 ? 'failed' : 'retry';
    }
  };
}
