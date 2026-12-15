import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { SessionAccess } from '../../shared/session-context.js';
import type { createMediaStorage, ImageObject } from '../media/storage.js';
import type { draftPhotoHandlers } from '../posts/draft-images.js';
import { api, bearer, invalidPathParameter, problem, sessionProblem } from '../../shared/http/http.js';
import { formats } from '../media/image-formats.js';
import { uuid } from '../../shared/uuid.js';

export type AvatarStorage = ReturnType<typeof createMediaStorage>;
export const sourceKey = (id: string) => `uploads/profile/${id}`;
const maxBytes = 10_000_000;

interface Upload {
  upload_id: string;
  content_type: keyof typeof formats;
  size_bytes: number;
  sha256: string;
  form_fields: Record<string, string>;
  upload_expires_at: Date;
  confirmation_expires_at: Date;
  updated_at: Date;
  status: 'pendingUpload' | 'processing' | 'ready' | 'rejected' | 'failed' | 'expired';
  failure_code: string | null;
}
const uploadColumns = `upload_id, content_type, size_bytes, sha256, form_fields, upload_expires_at,
  confirmation_expires_at, updated_at, status, failure_code`;

function statusView(upload: Upload, now: Date) {
  const expired = upload.status === 'pendingUpload' && upload.confirmation_expires_at <= now;
  return { uploadId: upload.upload_id, status: expired ? 'expired' : upload.status,
    updatedAt: expired ? upload.confirmation_expires_at : upload.updated_at,
    failureCode: upload.failure_code, redactionMode: null, previewUrl: null };
}

export async function registerAvatarUploads(app: FastifyInstance, identity: SessionAccess, storage: AvatarStorage,
  postPhotos?: ReturnType<typeof draftPhotoHandlers>) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return problem(reply, 400);
    request.log.error('Avatar upload operation did not complete');
    return problem(reply, 503);
  });
  app.post(`${api}/me/uploads`, { bodyLimit: 8192 }, async (request, reply) => {
    const result = await identity.withSession(bearer(request.headers.authorization), true, async (client, account, session, at) => {
      const idempotencyKey = request.headers['idempotency-key'];
      if (typeof idempotencyKey !== 'string' || !idempotencyKey.length || idempotencyKey.length > 128) return { code: 400 } as const;
      const body = request.body as { purpose?: string; contentType?: keyof typeof formats; sizeBytes?: number; sha256?: string };
      if (body?.purpose === 'finderResponsePhoto' || body?.purpose === 'appealEvidence') return { code: 422 } as const;
      if (!body || typeof body !== 'object' || Object.keys(body).length !== 4 || body.purpose !== 'avatar' ||
        typeof body.contentType !== 'string' || !Object.hasOwn(formats, body.contentType) ||
        typeof body.sizeBytes !== 'number' || !Number.isSafeInteger(body.sizeBytes) || body.sizeBytes < 1 ||
        typeof body.sha256 !== 'string' || !/^[\da-f]{64}$/i.test(body.sha256)) return { code: 400 } as const;
      if (body.sizeBytes > maxBytes) return { code: 422 } as const;
      const checksum = body.sha256.toLowerCase();
      let row = (await client.query<Upload>(`SELECT ${uploadColumns} FROM public.profile_uploads
        WHERE account_id = $1 AND idempotency_key = $2`, [account.account_id, idempotencyKey])).rows[0];
      if (row && (row.content_type !== body.contentType || row.size_bytes !== body.sizeBytes ||
        row.sha256 !== checksum || row.upload_expires_at <= at)) return { code: 409 } as const;
      if (!row) {
        const id = randomUUID();
        const signed = await storage.upload({
          object_key: sourceKey(id), content_type: body.contentType, size_bytes: body.sizeBytes, sha256: checksum,
        }, session.expires_at);
        if (!signed) return { code: 401 } as const;
        row = (await client.query<Upload>(`INSERT INTO public.profile_uploads
          (upload_id, account_id, idempotency_key, content_type, size_bytes, sha256, form_fields,
           upload_expires_at, confirmation_expires_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8::timestamptz + interval '10 minutes', $9)
          RETURNING ${uploadColumns}`,
        [id, account.account_id, idempotencyKey, body.contentType, body.sizeBytes, checksum, JSON.stringify(signed.fields), signed.expiration, at])).rows[0];
      }
      return { code: 201, row } as const;
    });
    if (result.status !== 'allowed') return sessionProblem(reply, result.status);
    const { value } = result;
    if (value.code !== 201) return problem(reply, value.code, undefined, value.code === 409 ? 'upload-grant-conflict' : undefined);
    const { row } = value;
    return reply.code(201).header('Location', `${api}/uploads/${row.upload_id}`).send({
      uploadId: row.upload_id, method: 'POST', uploadUrl: storage.uploadEndpoint, formFields: row.form_fields,
      uploadExpiresAt: row.upload_expires_at, confirmationExpiresAt: row.confirmation_expires_at,
    });
  });

  app.get<{ Params: { uploadId: string } }>(`${api}/uploads/:uploadId`, async (request, reply) => {
    if (postPhotos && request.params.uploadId.startsWith('post-')) return postPhotos.status.call(app, request, reply);
    const result = await identity.withSession(bearer(request.headers.authorization), false, async (client, account, _, at) => {
      if (invalidPathParameter(request.params)) return { invalid: true } as const;
      if (!uuid.test(request.params.uploadId)) return null;
      const { rows: [upload] } = await client.query<Upload>(`SELECT ${uploadColumns}
        FROM public.profile_uploads WHERE account_id = $1 AND upload_id = $2`, [account.account_id, request.params.uploadId]);
      return upload ? statusView(upload, at) : null;
    });
    if (result.status !== 'allowed') return sessionProblem(reply, result.status);
    if (result.value && 'invalid' in result.value) return problem(reply, 400);
    return result.value ?? problem(reply, 404);
  });

  app.post<{ Params: { uploadId: string } }>(`${api}/uploads/:uploadId/confirmations`, { bodyLimit: 8192 }, async (request, reply) => {
    if (postPhotos && request.params.uploadId.startsWith('post-')) return postPhotos.confirm.call(app, request, reply);
    const result = await identity.withSession(bearer(request.headers.authorization), true, async (client, account, session, at) => {
      const id = request.params.uploadId;
      if (!uuid.test(id)) return { code: 404 } as const;
      const body = request.body as { objectVersion?: string };
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => key !== 'objectVersion') ||
        (body.objectVersion !== undefined && (typeof body.objectVersion !== 'string' ||
          !body.objectVersion.length || body.objectVersion.length > 1024))) return { code: 400 } as const;
      const { rows: [upload] } = await client.query<Upload>(`SELECT ${uploadColumns}
        FROM public.profile_uploads WHERE account_id = $1 AND upload_id = $2 FOR UPDATE`, [account.account_id, id]);
      if (!upload) return { code: 404 } as const;
      if (upload.status !== 'pendingUpload') return { code: 200, status: statusView(upload, at) } as const;
      if (upload.confirmation_expires_at <= at) return { code: 409 } as const;
      const image: ImageObject = { object_key: sourceKey(id), ...upload };
      const version = await storage.confirmVersion(image, body.objectVersion);
      if (!version) return { code: 422 } as const;
      const now = new Date();
      if (session.expires_at <= now) return { code: 401 } as const;
      if (upload.confirmation_expires_at <= now) return { code: 409 } as const;
      const { rows: [processing] } = await client.query<Upload>(`UPDATE public.profile_uploads
        SET source_version = $2, status = 'processing', updated_at = $3, next_attempt_at = $3
        WHERE upload_id = $1 RETURNING ${uploadColumns}`, [id, version, now]);
      return { code: 202, status: statusView(processing, now) } as const;
    });
    if (result.status !== 'allowed') return sessionProblem(reply, result.status);
    if (result.value.code === 202) reply.header('Location', `${api}/uploads/${request.params.uploadId}`);
    return 'status' in result.value ? reply.code(result.value.code).send(result.value.status) : problem(reply, result.value.code);
  });
}

export function registerPublicAvatars(app: FastifyInstance, db: Pool, storage: AvatarStorage) {
  app.get<{ Params: { avatarId: string } }>(`${api}/avatars/:avatarId`, async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    const id = request.params.avatarId;
    if (!uuid.test(id)) return problem(reply, 404);
    try {
      const key = async () => (await db.query<{ rendition_key: string }>(
        'SELECT rendition_key FROM public.attached_avatar_renditions WHERE avatar_public_id = $1', [id])).rows[0]?.rendition_key;
      const rendition = await key();
      if (!rendition) return problem(reply, 404);
      const data = await storage.readAvatar(rendition);
      if (await key() !== rendition) return problem(reply, 404);
      if (!data) return problem(reply, 503);
      return reply.type('image/webp').send(data);
    } catch {
      request.log.error('Avatar rendition could not be read');
      return problem(reply, 503);
    }
  });
}
