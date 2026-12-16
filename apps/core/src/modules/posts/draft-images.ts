import { randomUUID } from 'node:crypto';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { uuid } from '../../shared/uuid.js';
import { formats } from '../media/image-formats.js';
import { sessionHandler, registerSessionErrors } from '../../shared/http/session-http.js';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { bodyRecord } from '../../shared/input.js';
import { ownDraft } from './draft-store.js';
import type { PostStorage } from './post-photos.js';
import { documentReview } from '../documents/reviews.js';

type Photo = {
  upload_id: string; content_type: keyof typeof formats; size_bytes: number; sha256: string;
  status: string; form_fields: Record<string, string>; updated_at: Date; upload_expires_at: Date;
  confirmation_expires_at: Date; source_version: string | null; rendition_key: string | null;
  failure_code: string | null;
  category_id?: string;
};
type PhotoParams = { uploadId: string };

export const draftPhotoKey = (id: string) => `uploads/posts/${id}`;

function validId(id: string) {
  return id.startsWith('post-') && uuid.test(id.slice(5));
}

export async function ownPhoto(request: FastifyRequest, context: SessionContext, write: boolean) {
  const { uploadId } = request.params as PhotoParams;
  if (!validId(uploadId)) throw new OperationError(404);
  const { rows: [upload] } = await context.client.query<Photo & { published_post_id: string | null; category_id: string }>(`
    SELECT u.*, d.published_post_id, d.category_id FROM public.draft_photo_uploads u
    JOIN public.post_drafts d USING (draft_id)
    WHERE u.upload_id = $1 AND d.account_id = $2 ${write ? 'FOR UPDATE OF d, u' : 'FOR SHARE OF d, u'}`,
    [uploadId, context.accountId]);
  if (!upload) throw new OperationError(404);
  if (write && upload.published_post_id) throw new OperationError(409);
  return upload;
}

async function statusView(photo: Photo, storage: PostStorage, context: SessionContext, withPreview = false) {
  const expired = photo.status === 'pendingUpload' && photo.confirmation_expires_at <= context.at;
  const document = photo.category_id !== undefined && isDocumentCategory(photo.category_id);
  let previewUrl = null;
  if (!document && withPreview && photo.status === 'ready' && photo.rendition_key) {
    previewUrl = await storage.signPostPreview(photo.rendition_key, 'image/webp', context.expiresAt);
  }
  return { uploadId: photo.upload_id, status: expired ? 'expired' : photo.status,
    updatedAt: expired ? photo.confirmation_expires_at : photo.updated_at,
    redactionMode: null, failureCode: photo.failure_code, previewUrl,
    ...(withPreview && photo.source_version && document ? { documentProcessing: await documentReview(context.client,
      photo.upload_id, photo.source_version, context.accountId, storage, context.expiresAt) } : {}) };
}

export function draftPhotoHandlers(identity: SessionAccess, storage: PostStorage) {
  return {
    status: sessionHandler(identity, false, async (request, context) =>
      ({ body: await statusView(await ownPhoto(request, context, false), storage, context, true) })),
    confirm: sessionHandler(identity, true, async (request, context) => {
      const { objectVersion } = bodyRecord(request.body, ['objectVersion']);
      if (objectVersion !== undefined && (typeof objectVersion !== 'string' ||
        !objectVersion.length || objectVersion.length > 1024)) throw new OperationError(400);
      const photo = await ownPhoto(request, context, true);
      if (photo.status !== 'pendingUpload') return { body: await statusView(photo, storage, context) };
      if (photo.confirmation_expires_at <= context.at) throw new OperationError(409);
      const version = await storage.confirmVersion({ object_key: draftPhotoKey(photo.upload_id), ...photo }, objectVersion);
      if (!version) throw new OperationError(422);
      const now = new Date();
      if (context.expiresAt <= now) throw new OperationError(401);
      if (photo.confirmation_expires_at <= now) throw new OperationError(409);
      const { rows: [updated] } = await context.client.query<Photo>(`
        UPDATE public.draft_photo_uploads SET source_version = $2, status = 'processing',
          updated_at = $3, next_attempt_at = $3 WHERE upload_id = $1 RETURNING *`, [photo.upload_id, version, now]);
      return { status: 202, location: `${api}/uploads/${photo.upload_id}`, body: await statusView(updated, storage, context) };
    }),
  };
}

export async function registerDraftUploads(app: FastifyInstance, identity: SessionAccess, storage: PostStorage) {
  registerSessionErrors(app);
  app.post(`${api}/post-drafts/:draftId/uploads`, { bodyLimit: 8192 }, sessionHandler(identity, true, async (request, context) => {
    const { draftId } = request.params as { draftId: string };
    const draft = await ownDraft(context, draftId, true);
    const key = request.headers['idempotency-key'];
    const { contentType, sizeBytes, sha256 } = bodyRecord(request.body, ['contentType', 'sizeBytes', 'sha256']);
    if (typeof key !== 'string' || !key.length || key.length > 128) throw new OperationError(400);
    if (typeof contentType !== 'string' || !Object.hasOwn(formats, contentType)) {
      throw new OperationError(400, 'contentType', 'INVALID_IMAGE_FORMAT');
    }
    if (typeof sizeBytes !== 'number' || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      throw new OperationError(400, 'sizeBytes', 'INVALID_IMAGE_SIZE');
    }
    if (typeof sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(sha256)) {
      throw new OperationError(400, 'sha256', 'INVALID_CHECKSUM');
    }
    if (sizeBytes > 10_000_000) throw new OperationError(422, 'sizeBytes', 'PHOTO_TOO_LARGE');
    const hash = sha256.toLowerCase();
    const { client } = context;
    let { rows: [photo] } = await client.query<Photo>(`
      SELECT * FROM public.draft_photo_uploads WHERE draft_id = $1 AND idempotency_key = $2`, [draftId, key]);
    if (photo) {
      if (photo.content_type !== contentType || photo.size_bytes !== sizeBytes || photo.sha256 !== hash) {
        throw new OperationError(409, undefined, 'UPLOAD_GRANT_CONFLICT');
      }
    } else {
      const { rows: [usage] } = await client.query<{ total: number }>(`
        SELECT count(*)::integer AS total FROM public.draft_photo_uploads WHERE draft_id = $1 AND
        (upload_id = ANY($2::text[]) OR (status = 'pendingUpload' AND confirmation_expires_at > $3)
          OR status = 'processing')`, [draftId, draft.photo_ids, context.at]);
      if (usage.total >= 5) throw new OperationError(422, 'photoUploadIds', 'PHOTO_LIMIT_REACHED');
      const id = 'post-' + randomUUID();
      const signed = await storage.upload({
        object_key: draftPhotoKey(id), content_type: contentType, size_bytes: sizeBytes, sha256: hash,
      }, context.expiresAt);
      if (!signed) throw new OperationError(401);
      ({ rows: [photo] } = await client.query<Photo>(`
        INSERT INTO public.draft_photo_uploads (upload_id, draft_id, idempotency_key, content_type, size_bytes,
          sha256, form_fields, upload_expires_at, confirmation_expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, LEAST($8::timestamptz + interval '10 minutes', $9)) RETURNING *`,
        [id, draftId, key, contentType, sizeBytes, hash, JSON.stringify(signed.fields), signed.expiration, context.expiresAt]));
    }
    return { status: 201, location: `${api}/uploads/${photo.upload_id}`, body: {
      uploadId: photo.upload_id, method: 'POST', uploadUrl: storage.uploadEndpoint, formFields: photo.form_fields,
      uploadExpiresAt: photo.upload_expires_at, confirmationExpiresAt: photo.confirmation_expires_at,
    } };
  }));
}
