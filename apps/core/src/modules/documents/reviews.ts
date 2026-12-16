import type { PoolClient } from 'pg';
import type { PostStorage } from '../posts/post-photos.js';
import { documentPolicyVersion } from './providers.js';
import { OperationError } from '../../shared/operation-error.js';

export async function documentActor(client: PoolClient, accountId: string) {
  await client.query("SELECT set_config('app.document_actor', $1, true)", [accountId]);
}

export async function documentReview(client: PoolClient, uploadId: string, sourceVersion: string | null,
  accountId: string, storage: PostStorage, expiresAt: Date) {
  await documentActor(client, accountId);
  const { rows: [job] } = await client.query<{ job_id: string; status: string; rendition_key: string | null; review_reasons: string[] }>(`
    SELECT job_id, status, rendition_key, review_reasons FROM public.document_processing_jobs
    WHERE upload_id = $1 AND source_version = $2 AND policy_version = $3`, [uploadId, sourceVersion, documentPolicyVersion]);
  if (!job) return null;
  const previewUrl = ['needsReview', 'approved'].includes(job.status) && job.rendition_key
    ? await storage.signPostPreview(job.rendition_key, 'image/webp', expiresAt) : null;
  return { jobId: job.job_id, status: job.status, previewUrl, reviewReasons: job.review_reasons };
}

export async function approvedDocumentRenditions(client: PoolClient, accountId: string, ids: string[]) {
  await documentActor(client, accountId);
  const { rows } = await client.query<{ upload_id: string; rendition_key: string }>(`
    SELECT j.upload_id, j.rendition_key FROM public.document_processing_jobs j
    JOIN public.draft_photo_uploads u ON u.upload_id = j.upload_id AND u.source_version = j.source_version
    WHERE j.upload_id = ANY($1::text[]) AND j.status = 'approved' AND j.policy_version = $2`,
  [ids, documentPolicyVersion]);
  if (rows.length !== ids.length) throw new OperationError(422, 'photoUploadIds', 'DOCUMENT_REVIEW_REQUIRED');
  return new Map(rows.map(row => [row.upload_id, row.rendition_key]));
}
