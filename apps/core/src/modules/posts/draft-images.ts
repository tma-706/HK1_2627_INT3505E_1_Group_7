import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { api, uuid } from '../profile/http.js';
import { formats } from '../profile/media.js';
import { draftHandler, type DraftContext } from './draft-http.js';
import { DraftError, bodyRecord } from './draft-policy.js';
import { ownDraft } from './drafts.js';
import type { PostStorage } from './post-photos.js';

type Photo = {
  upload_id: string; draft_id: string; content_type: keyof typeof formats; size_bytes: number; sha256: string;
  status: string; form_fields: Record<string, string>; updated_at: Date; upload_expires_at: Date;
  confirmation_expires_at: Date; source_version: string | null; rendition_key: string | null;
  redaction_mode: string | null; failure_code: string | null;
};
type PhotoParams = { uploadId: string };
export type Region = { x: number; y: number; width: number; height: number };

export const draftPhotoKey = (id: string) => `uploads/posts/${id}`;

function validId(id: string) {
  return id.startsWith('post-') && uuid.test(id.slice(5));
}

async function ownPhoto(request: FastifyRequest, context: DraftContext, write: boolean) {
  const { uploadId } = request.params as PhotoParams;
  if (!validId(uploadId)) throw new DraftError(404);
  const { rows: [upload] } = await context.client.query<Photo & { published_post_id: string | null; post_type: 'lost' | 'found' }>(`
    SELECT u.*, d.published_post_id, d.type AS post_type FROM public.draft_photo_uploads u
    JOIN public.post_drafts d USING (draft_id)
    WHERE u.upload_id = $1 AND d.account_id = $2 ${write ? 'FOR UPDATE OF d, u' : 'FOR SHARE OF d, u'}`,
    [uploadId, context.accountId]);
  if (!upload) throw new DraftError(404);
  if (write && upload.published_post_id) throw new DraftError(409);
  return upload;
}

async function statusView(photo: Photo & { post_type?: 'lost' | 'found' }, storage: PostStorage, context: DraftContext, withPreview = false) {
  const expired = photo.status === 'pendingUpload' && photo.confirmation_expires_at <= context.at;
  let previewUrl = null;
  if (withPreview && photo.post_type === 'found' && photo.status === 'awaitingRedaction' && photo.source_version) {
    previewUrl = await storage.signPostPreview(draftPhotoKey(photo.upload_id), photo.content_type, context.expiresAt, photo.source_version);
  } else if (withPreview && photo.status === 'ready' && photo.rendition_key) {
    previewUrl = await storage.signPostPreview(photo.rendition_key, 'image/webp', context.expiresAt);
  }
  return { uploadId: photo.upload_id, status: expired ? 'expired' : photo.status,
    updatedAt: expired ? photo.confirmation_expires_at : photo.updated_at,
    redactionMode: photo.redaction_mode, failureCode: photo.failure_code, previewUrl };
}

function regionsOf(input: unknown) {
  const { regions } = bodyRecord(input, ['regions']);
  if (!Array.isArray(regions) || regions.length > 24) throw new DraftError(400, 'regions', 'INVALID_REGIONS');
  return regions.map((value): Region => {
    const { x, y, width, height } = bodyRecord(value, ['x', 'y', 'width', 'height']);
    if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number' ||
        ![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 ||
        x + width > 1 || y + height > 1) throw new DraftError(400, 'regions', 'INVALID_REGION');
    return { x, y, width, height };
  });
}

export function draftPhotoHandlers(identity: IdentityService, storage: PostStorage) {
  return {
    status: draftHandler(identity, false, async (request, context) =>
      ({ body: await statusView(await ownPhoto(request, context, false), storage, context, true) })),
    confirm: draftHandler(identity, true, async (request, context) => {
      const { objectVersion } = bodyRecord(request.body, ['objectVersion']);
      if (objectVersion !== undefined && (typeof objectVersion !== 'string' ||
        !objectVersion.length || objectVersion.length > 1024)) throw new DraftError(400);
      const photo = await ownPhoto(request, context, true);
      if (photo.status !== 'pendingUpload') return { body: await statusView(photo, storage, context) };
      if (photo.confirmation_expires_at <= context.at) throw new DraftError(409);
      const version = await storage.confirmVersion({ object_key: draftPhotoKey(photo.upload_id), ...photo }, objectVersion);
      if (!version) throw new DraftError(422);
      const now = new Date();
      if (context.expiresAt <= now) throw new DraftError(401);
      if (photo.confirmation_expires_at <= now) throw new DraftError(409);
      const { rows: [updated] } = await context.client.query<Photo>(`
        UPDATE public.draft_photo_uploads SET source_version = $2, status = 'processing',
          updated_at = $3, next_attempt_at = $3 WHERE upload_id = $1 RETURNING *`, [photo.upload_id, version, now]);
      return { status: 202, location: `${api}/uploads/${photo.upload_id}`, body: await statusView(updated, storage, context) };
    }),
  };
}

export async function registerDraftUploads(app: FastifyInstance, identity: IdentityService, storage: PostStorage) {
  app.post(`${api}/post-drafts/:draftId/uploads`, { bodyLimit: 8192 }, draftHandler(identity, true, async (request, context) => {
    const { draftId } = request.params as { draftId: string };
    const draft = await ownDraft(context, draftId, true);
    const key = request.headers['idempotency-key'];
    const { contentType, sizeBytes, sha256 } = bodyRecord(request.body, ['contentType', 'sizeBytes', 'sha256']);
    if (typeof key !== 'string' || !key.length || key.length > 128) throw new DraftError(400);
    if (typeof contentType !== 'string' || !Object.hasOwn(formats, contentType)) {
      throw new DraftError(400, 'contentType', 'INVALID_IMAGE_FORMAT');
    }
    if (typeof sizeBytes !== 'number' || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      throw new DraftError(400, 'sizeBytes', 'INVALID_IMAGE_SIZE');
    }
    if (typeof sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(sha256)) {
      throw new DraftError(400, 'sha256', 'INVALID_CHECKSUM');
    }
    if (sizeBytes > 10_000_000) throw new DraftError(422, 'sizeBytes', 'PHOTO_TOO_LARGE');
    const hash = sha256.toLowerCase();
    const { client } = context;
    let { rows: [photo] } = await client.query<Photo>(`
      SELECT * FROM public.draft_photo_uploads WHERE draft_id = $1 AND idempotency_key = $2`, [draftId, key]);
    if (photo) {
      if (photo.content_type !== contentType || photo.size_bytes !== sizeBytes || photo.sha256 !== hash) {
        throw new DraftError(409, undefined, 'UPLOAD_GRANT_CONFLICT');
      }
    } else {
      const { rows: [usage] } = await client.query<{ total: number }>(`
        SELECT count(*)::integer AS total FROM public.draft_photo_uploads WHERE draft_id = $1 AND
        (upload_id = ANY($2::text[]) OR (status = 'pendingUpload' AND confirmation_expires_at > $3)
          OR status = 'processing')`, [draftId, draft.photo_ids, context.at]);
      if (usage.total >= 5) throw new DraftError(422, 'photoUploadIds', 'PHOTO_LIMIT_REACHED');
      const id = 'post-' + randomUUID();
      const signed = await storage.upload({
        object_key: draftPhotoKey(id), content_type: contentType, size_bytes: sizeBytes, sha256: hash,
      }, context.expiresAt);
      if (!signed) throw new DraftError(401);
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

  app.put(`${api}/uploads/:uploadId/redaction-regions`, { bodyLimit: 8192 }, draftHandler(identity, true, async (request, context) => {
    const photo = await ownPhoto(request, context, true);
    if (photo.post_type !== 'found') throw new DraftError(404);
    if (photo.status !== 'awaitingRedaction' && photo.status !== 'ready') throw new DraftError(409);
    const regions = regionsOf(request.body);
    const { rows: [updated] } = await context.client.query<Photo>(`
      UPDATE public.draft_photo_uploads SET regions = $2, status = 'processing', rendition_key = NULL, public_clues = NULL,
        updated_at = now(), attempts = 0, next_attempt_at = now() WHERE upload_id = $1 RETURNING *`,
      [photo.upload_id, JSON.stringify(regions)]);
    await context.client.query('UPDATE public.post_drafts SET revision = revision + 1, updated_at = now() WHERE draft_id = $1',
      [photo.draft_id]);
    return { status: 202, location: `${api}/uploads/${photo.upload_id}`, body: await statusView(updated, storage, context) };
  }));
}
