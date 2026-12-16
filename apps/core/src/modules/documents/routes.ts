import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { uuid } from '../../shared/uuid.js';
import { registerSessionErrors, sessionHandler } from '../../shared/http/session-http.js';
import { ownPhoto } from '../posts/draft-images.js';
import { bodyRecord } from '../../shared/input.js';
import { OperationError } from '../../shared/operation-error.js';
import type { PostStorage } from '../posts/post-photos.js';
import { documentActor, documentReview } from './reviews.js';
import { documentPolicyVersion } from './providers.js';

export async function registerDocumentRoutes(app: FastifyInstance, identity: SessionAccess, storage: PostStorage, processingEnabled: boolean) {
  registerSessionErrors(app);
  app.post(`${api}/uploads/:uploadId/redaction-jobs`, { bodyLimit: 1024 }, sessionHandler(identity, true, async (request, context) => {
    bodyRecord(request.body ?? {}, []);
    const photo = await ownPhoto(request, context, true);
    if (!isDocumentCategory(photo.category_id)) throw new OperationError(422, 'categoryId', 'DOCUMENT_CATEGORY_REQUIRED');
    if (!processingEnabled) throw new OperationError(503, undefined, 'DOCUMENT_PROCESSING_UNAVAILABLE');
    if (!photo.source_version || !['processing', 'ready'].includes(photo.status)) throw new OperationError(409);
    await documentActor(context.client, context.accountId);
    await context.client.query(`INSERT INTO public.document_processing_jobs
      (job_id, account_id, upload_id, source_version, policy_version) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (upload_id, source_version, policy_version) DO UPDATE SET status='queued',attempts=0,
        next_attempt_at=now(),updated_at=now() WHERE document_processing_jobs.status='failed'`,
    [randomUUID(), context.accountId, photo.upload_id, photo.source_version, documentPolicyVersion]);
    return { status: 202, location: `${api}/uploads/${photo.upload_id}`, body: await documentReview(
      context.client, photo.upload_id, photo.source_version, context.accountId, storage, context.expiresAt) };
  }));
  app.post(`${api}/uploads/:uploadId/redaction-approvals`, { bodyLimit: 1024 }, sessionHandler(identity, true, async (request, context) => {
    const { jobId } = bodyRecord(request.body, ['jobId']);
    if (typeof jobId !== 'string' || !uuid.test(jobId)) throw new OperationError(400);
    const photo = await ownPhoto(request, context, true);
    if (!isDocumentCategory(photo.category_id)) throw new OperationError(422, 'categoryId', 'DOCUMENT_CATEGORY_REQUIRED');
    await documentActor(context.client, context.accountId);
    const { rows } = await context.client.query(`UPDATE public.document_processing_jobs SET status = 'approved', updated_at = now()
      WHERE job_id = $1 AND upload_id = $2 AND source_version = $3 AND policy_version = $4
        AND status IN ('needsReview', 'approved') RETURNING job_id`,
    [jobId, photo.upload_id, photo.source_version, documentPolicyVersion]);
    if (!rows.length) throw new OperationError(409);
    return { body: await documentReview(context.client, photo.upload_id, photo.source_version,
      context.accountId, storage, context.expiresAt) };
  }));
}
