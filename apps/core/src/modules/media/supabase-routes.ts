import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Busboy, type BusboyInstance } from '@fastify/busboy';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { maxImageBytes, supabasePreviewPath, supabaseUploadPath, type createSupabaseMediaStorage } from './supabase-storage.js';

type Storage = ReturnType<typeof createSupabaseMediaStorage>;
type InvalidUpload = 400 | 403 | 408 | 413 | 422 | 429;
const maxBodyBytes = maxImageBytes + 8192;
const uploadReceiveMs = 30_000;
const grantReceiveMs = 5000;
const maxPendingUploads = 4;

const problems = {
  400: ['INVALID_REQUEST', 'Biểu mẫu tải ảnh không hợp lệ.'],
  403: ['UPLOAD_GRANT_INVALID', 'Quyền tải ảnh không hợp lệ hoặc đã hết hạn.'],
  404: ['RESOURCE_NOT_FOUND', 'Ảnh không có sẵn.'],
  408: ['UPLOAD_TIMEOUT', 'Quá thời gian nhận ảnh.'],
  413: ['IMAGE_TOO_LARGE', 'Ảnh vượt dung lượng cho phép.'],
  422: ['IMAGE_MISMATCH', 'Ảnh không khớp với quyền tải đã cấp.'],
  429: ['UPLOAD_BUSY', 'Đang nhận ảnh khác. Vui lòng thử lại.'],
  503: ['SERVICE_UNAVAILABLE', 'Kho ảnh tạm thời không khả dụng.'],
} as const;

function problem(reply: FastifyReply, status: keyof typeof problems) {
  const [code, title] = problems[status];
  return reply.code(status).type('application/problem+json').send({
    type: 'urn:campus-lost-found:problem:' + code.toLowerCase().replaceAll('_', '-'),
    title, status, code,
  });
}

function uploadProblem(reply: FastifyReply, status: InvalidUpload) {
  reply.header('Connection', 'close');
  if (status === 429) reply.header('Retry-After', '1');
  return problem(reply, status);
}

async function receiveUpload(request: FastifyRequest, storage: Storage, reserveImageBuffer: () => boolean) {
  const payload = request.body;
  const contentType = request.headers['content-type'];
  if (!(payload instanceof Readable) || !contentType) return { status: 400 } as const;
  if (Number(request.headers['content-length']) > maxBodyBytes) return { status: 413 } as const;
  let parser: BusboyInstance;
  try {
    parser = new Busboy({
      headers: { 'content-type': contentType },
      limits: { files: 1, fields: 1, parts: 3, fieldSize: 1024, fileSize: maxImageBytes + 1, headerPairs: 16, headerSize: 2048 },
    });
  } catch {
    return { status: 400 } as const;
  }
  let received = 0;
  let invalid: InvalidUpload | undefined;
  const bounded = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > maxBodyBytes) {
        invalid = 413;
        callback(new Error('Upload body limit exceeded'));
      } else callback(null, chunk);
    },
  });
  function fail(status: InvalidUpload) {
    invalid ??= status;
    bounded.destroy(new Error('Invalid upload'));
  }

  const form: { grant?: NonNullable<ReturnType<Storage['openUpload']>>; bytes?: Buffer } = {};
  let size = 0;
  const digest = createHash('sha256');
  const grantTimeout = setTimeout(() => fail(408), grantReceiveMs).unref();
  parser.on('field', (name, value, truncatedName, truncatedValue) => {
    if (name !== 'grant' || truncatedName || truncatedValue) return fail(400);
    const grant = storage.openUpload(value);
    if (!grant) return fail(403);
    if (!reserveImageBuffer()) return fail(429);
    clearTimeout(grantTimeout);
    form.grant = grant;
  });
  parser.on('file', (name, stream, _filename, encoding, mimeType) => {
    stream.on('error', () => fail(400));
    stream.on('limit', () => fail(413));
    const expected = form.grant;
    if (name !== 'file' || !expected) return fail(400);
    if (mimeType !== expected.content_type || !['7bit', '8bit', 'binary'].includes(encoding)) return fail(422);
    const buffer = Buffer.allocUnsafe(expected.size_bytes);
    form.bytes = buffer;
    stream.on('data', (chunk: Buffer) => {
      if (size + chunk.length > maxImageBytes) return fail(413);
      if (size + chunk.length > buffer.length) return fail(422);
      chunk.copy(buffer, size);
      size += chunk.length;
      digest.update(chunk);
    });
  });
  parser.on('filesLimit', () => fail(400));
  parser.on('fieldsLimit', () => fail(400));
  parser.on('partsLimit', () => fail(400));
  const timeLimit = AbortSignal.timeout(uploadReceiveMs);
  const parsed = pipeline(bounded, parser, { signal: timeLimit });
  const disconnect = () => bounded.destroy(new Error('Upload connection closed'));
  payload.once('error', disconnect);
  request.raw.once('aborted', disconnect);
  payload.pipe(bounded);
  try {
    await parsed;
  } catch {
    return { status: invalid ?? (timeLimit.aborted ? 408 : 400) } as const;
  } finally {
    clearTimeout(grantTimeout);
    payload.unpipe(bounded);
    payload.off('error', disconnect);
    request.raw.off('aborted', disconnect);
  }

  if (invalid) return { status: invalid } as const;
  const { grant, bytes } = form;
  if (!grant || !bytes) return { status: 400 } as const;
  const hash = digest.digest('hex');
  if (size !== bytes.length || hash !== grant.sha256) return { status: 422 } as const;
  return { grant, bytes, hash };
}

export async function registerSupabaseMedia(app: FastifyInstance, storage: Storage) {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Referrer-Policy', 'no-referrer').header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
  });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return problem(reply, 400);
    request.log.error('Private media transfer failed');
    return problem(reply, 503);
  });
  app.addContentTypeParser('multipart/form-data', (_request, payload, done) => done(null, payload));

  let receiving = false;
  let pending = 0;
  app.post(supabaseUploadPath, { bodyLimit: maxBodyBytes }, async (request, reply) => {
    if (receiving || pending >= maxPendingUploads) return uploadProblem(reply, 429);
    pending++;
    let reserved = false;
    try {
      const upload = await receiveUpload(request, storage, () => {
        if (receiving) return false;
        receiving = reserved = true;
        return true;
      });
      if ('status' in upload && upload.status) return uploadProblem(reply, upload.status);
      const { grant, bytes, hash } = upload;
      const version = await storage.storeUpload(grant, bytes, hash);
      if (!version) return problem(reply, 403);
      return reply.code(204).header('x-amz-version-id', version).send();
    } finally {
      pending--;
      if (reserved) receiving = false;
    }
  });

  app.get<{ Querystring: { token?: string } }>(supabasePreviewPath, { exposeHeadRoute: false }, async (request, reply) => {
    const token = request.query.token;
    if (typeof token !== 'string') return problem(reply, 404);
    const image = await storage.readPreview(token);
    if (!image) return problem(reply, 404);
    return reply.type(image.type).send(image.bytes);
  });
}
