import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { ImageObject } from './storage.js';

export const supabaseUploadPath = '/_media/upload';
export const supabasePreviewPath = '/_media/preview';
export const maxImageBytes = 10_000_000;
const maxRenditionBytes = 2_000_000;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const storageTimeout = 8000;

interface Config {
  projectUrl: string;
  bucket: string;
  key: string;
  grantSecret: string;
  origin: string;
  uploadSeconds: number;
}

interface UploadGrant extends ImageObject {
  expires: number;
}

interface StorageErrorBody {
  statusCode?: string | number;
  code?: string;
  error?: string;
  message?: string;
}

type StorageRequest = RequestInit & { duplex?: 'half' };

function objectKey(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 &&
    value.split('/').every(part => /^[a-z\d][a-z\d_.-]*$/i.test(part));
}

function validImage(image: Partial<ImageObject>): image is ImageObject {
  return objectKey(image.object_key) && /^uploads\/(?:avatar|profile|posts)\/[\w-]+$/.test(image.object_key) &&
    typeof image.content_type === 'string' && imageTypes.includes(image.content_type) &&
    typeof image.size_bytes === 'number' && Number.isSafeInteger(image.size_bytes) &&
    image.size_bytes >= 1 && image.size_bytes <= maxImageBytes &&
    typeof image.sha256 === 'string' && /^[a-f\d]{64}$/.test(image.sha256);
}

function httpsOrigin(value: string, name: string) {
  if (!URL.canParse(value)) throw new Error(name + ' must be an HTTPS origin');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error(name + ' must be an HTTPS origin');
  return url.origin;
}

function sha256(data: Buffer) {
  return createHash('sha256').update(data).digest('hex');
}

function sourceVersion(image: ImageObject) {
  return 'sha256-' + createHash('sha256').update(image.object_key).update('\0').update(image.sha256).digest('hex');
}

export function createSupabaseMediaStorage(config: Config) {
  const api = httpsOrigin(config.projectUrl, 'LF_SUPABASE_URL') + '/storage/v1';
  const origin = httpsOrigin(config.origin, 'Public gateway');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(config.bucket)) throw new Error('Invalid LF_SUPABASE_STORAGE_BUCKET');
  if (Buffer.byteLength(config.grantSecret) < 32) throw new Error('LF_MEDIA_GRANT_SECRET must be at least 32 bytes');
  const bucket = '/object/' + config.bucket;

  function signature(purpose: 'upload' | 'preview', payload: string) {
    return createHmac('sha256', config.grantSecret).update(purpose + '.' + payload).digest();
  }

  function sign(purpose: 'upload' | 'preview', fields: object) {
    const payload = Buffer.from(JSON.stringify(fields)).toString('base64url');
    return payload + '.' + signature(purpose, payload).toString('base64url');
  }

  function open(purpose: 'upload' | 'preview', token: string) {
    if (token.length > 1024 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
    const [payload, mac] = token.split('.');
    if (!timingSafeEqual(signature(purpose, payload), Buffer.from(mac, 'base64url'))) return null;
    const fields = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!Number.isSafeInteger(fields.expires) || fields.expires <= Date.now()) return null;
    return fields;
  }

  function objectPath(base: string, key: string) {
    if (!objectKey(key)) throw new Error('Invalid media object key');
    return base + '/' + key.split('/').map(encodeURIComponent).join('/');
  }

  function request(path: string, init: StorageRequest = {}) {
    const headers = new Headers(init.headers);
    headers.set('apikey', config.key);
    if (!config.key.startsWith('sb_secret_')) headers.set('Authorization', 'Bearer ' + config.key);
    return fetch(api + path, {
      ...init, headers, redirect: 'error', signal: init.signal ?? AbortSignal.timeout(storageTimeout),
    });
  }

  async function read(key: string, limit: number, expectedType?: string) {
    const response = await request(objectPath('/object/authenticated/' + config.bucket, key));
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    // Some Storage responses use HTTP 400 for an object with a missing row.
    if (response.status === 400) {
      const error = await response.json().catch(() => null) as StorageErrorBody | null;
      if (String(error?.statusCode) === '404' || error?.error === 'not_found' || error?.code === 'NoSuchKey') return null;
    }
    if (!response.ok) {
      if (!response.bodyUsed) await response.body?.cancel();
      throw new Error('Supabase storage read failed');
    }
    if (!response.body || (expectedType && response.headers.get('content-type')?.split(';')[0] !== expectedType)) {
      await response.body?.cancel();
      return null;
    }
    const chunks: Uint8Array[] = [];
    const reader = response.body.getReader();
    let size = 0;
    try {
      for (;;) {
        const result = await reader.read();
        if (result.done) return Buffer.concat(chunks, size);
        size += result.value.byteLength;
        if (size > limit) {
          await reader.cancel();
          return null;
        }
        chunks.push(result.value);
      }
    } finally {
      reader.releaseLock();
    }
  }

  async function readSource(image: ImageObject, version: string) {
    if (!validImage(image) || version !== sourceVersion(image)) return null;
    const data = await read(image.object_key, image.size_bytes, image.content_type);
    return data?.length === image.size_bytes && sha256(data) === image.sha256 ? data : null;
  }

  async function createObject(key: string, type: string, bytes: Buffer, signal?: AbortSignal) {
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset === bytes.length) return controller.close();
        const chunk = bytes.subarray(offset, offset + 64 * 1024);
        offset += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const response = await request(objectPath(bucket, key), {
      method: 'POST', signal, body, duplex: 'half',
      headers: { 'Content-Type': type, 'Content-Length': String(bytes.length),
        'Cache-Control': 'private, no-store', 'x-upsert': 'false' },
    });
    if (response.status === 400 || response.status === 409) {
      const error = await response.json().catch(() => null) as StorageErrorBody | null;
      if (String(error?.statusCode) === '409' ||
          ['ResourceAlreadyExists', 'KeyAlreadyExists', 'already_exists'].includes(error?.code ?? '') ||
          ['Duplicate', 'already_exists'].includes(error?.error ?? '') ||
          error?.message?.toLowerCase() === 'asset already exists') return false;
    } else await response.body?.cancel();
    if (response.ok) return true;
    throw new Error('Supabase storage write failed');
  }

  async function remove(keys: string[]) {
    const response = await request(bucket, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: keys }),
    });
    await response.body?.cancel();
    if (!response.ok && response.status !== 404) throw new Error('Supabase storage removal failed');
  }

  async function list(prefix: string): Promise<{ id: string | null; name: string }[]> {
    const response = await request('/object/list/' + config.bucket, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Supabase storage list failed');
    }
    return await response.json() as { id: string | null; name: string }[];
  }

  async function removeDirectory(directory: string) {
    let previouslyListed: string | undefined;
    for (;;) {
      const entries = await list(directory + '/');
      if (!entries.length) return;
      if (entries[0].name === previouslyListed) throw new Error('Supabase storage removal did not complete');
      previouslyListed = entries[0].name;
      const objects = entries.map(entry => {
        if (!objectKey(entry.name) || entry.name.includes('/') || !entry.id) {
          throw new Error('Unexpected entry in media rendition directory');
        }
        return directory + '/' + entry.name;
      });
      await remove(objects);
    }
  }

  function previewUrl(key: string, contentType: string, availableUntil: Date, limit: number) {
    const expires = Math.min(Date.now() + 60_000, +availableUntil);
    if (expires - Date.now() < 1000) return null;
    const token = sign('preview', { key, contentType, expires, limit });
    return origin + supabasePreviewPath + '?token=' + token;
  }

  return {
    kind: 'supabase' as const,
    uploadEndpoint: origin + supabaseUploadPath,
    close() {},
    async ready() {
      const response = await request('/bucket/' + config.bucket, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Supabase media bucket is unavailable');
      }
      const metadata = await response.json() as { public?: boolean };
      if (metadata.public !== false) throw new Error('Supabase media bucket must be private');
    },
    async upload(image: ImageObject, availableUntil: Date) {
      if (!validImage(image)) throw new Error('Invalid media upload declaration');
      const now = Date.now();
      const expires = Math.min(now + config.uploadSeconds * 1000, +availableUntil);
      if (expires - now < 1000) return null;
      const fields = { grant: sign('upload', { ...image, expires }) };
      return { fields, url: origin + supabaseUploadPath, expiration: new Date(expires) };
    },
    openUpload(token: string): UploadGrant | null {
      const fields = open('upload', token);
      return fields && validImage(fields) ? fields as UploadGrant : null;
    },
    async storeUpload(grant: UploadGrant, bytes: Buffer, digest: string) {
      const remaining = grant.expires - Date.now();
      if (remaining <= 0) return null;
      if (bytes.length !== grant.size_bytes || digest !== grant.sha256) return null;
      const version = sourceVersion(grant);
      const created = await createObject(grant.object_key, grant.content_type, bytes,
        AbortSignal.timeout(Math.min(30_000, remaining)));
      if (created || await readSource(grant, version)) return version;
      throw new Error('Supabase storage write did not commit the expected bytes');
    },
    async confirmVersion(image: ImageObject, claimed?: string) {
      const version = sourceVersion(image);
      if (claimed !== undefined && claimed !== version) return null;
      return await readSource(image, version) ? version : null;
    },
    readSource,
    async writeAvatar(key: string, data: Buffer) {
      if (await createObject(key, 'image/webp', data)) return;
      const existing = await read(key, data.length, 'image/webp');
      if (!existing?.equals(data)) throw new Error('Supabase rendition write failed');
    },
    readAvatar(key: string) {
      return read(key, maxRenditionBytes, 'image/webp');
    },
    async signPostPreview(key: string, contentType: string, availableUntil: Date, _version?: string) {
      if (!objectKey(key) || !key.startsWith('renditions/') || contentType !== 'image/webp') return null;
      return previewUrl(key, contentType, availableUntil, maxRenditionBytes);
    },
    async preview(image: ImageObject, availableUntil: Date) {
      if (!await readSource(image, sourceVersion(image))) return null;
      return previewUrl(image.object_key, image.content_type, availableUntil, image.size_bytes);
    },
    async readPreview(token: string) {
      const fields = open('preview', token);
      if (!fields) return null;
      const bytes = await read(fields.key, fields.limit, fields.contentType);
      return bytes && fields.expires > Date.now() ? { bytes, type: fields.contentType as string } : null;
    },
    async removeVersions(prefix: string, exact: boolean) {
      if (exact && objectKey(prefix)) return remove([prefix]);
      if (!exact && prefix.endsWith('/') && objectKey(prefix.slice(0, -1))) {
        return removeDirectory(prefix.slice(0, -1));
      }
      throw new Error('Invalid media cleanup key');
    },
  };
}
