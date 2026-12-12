import { createHash } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, ListObjectVersionsCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createSupabaseMediaStorage } from './supabase-storage.js';

export interface ImageObject {
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(name + ' is required for private media');
  return value;
}

function provider() {
  const value = process.env.LF_MEDIA_PROVIDER ?? (process.env.LF_S3_ENDPOINT ? 's3' : undefined);
  if (value !== undefined && value !== 's3' && value !== 'supabase') throw new Error('Invalid LF_MEDIA_PROVIDER');
  return value;
}

export function mediaStorageEnabled() {
  return provider() !== undefined;
}

export function createMediaStorage(worker = false, origin = process.env.LF_PUBLIC_GATEWAY_ORIGIN ?? process.env.RENDER_EXTERNAL_URL) {
  const uploadSeconds = Number(process.env.LF_MEDIA_UPLOAD_SECONDS ?? 300);
  if (!Number.isInteger(uploadSeconds) || uploadSeconds < 1 || uploadSeconds > 300) {
    throw new Error('LF_MEDIA_UPLOAD_SECONDS must be an integer between 1 and 300');
  }
  if (provider() === 'supabase') {
    return createSupabaseMediaStorage({
      projectUrl: required('LF_SUPABASE_URL'),
      bucket: required('LF_SUPABASE_STORAGE_BUCKET'),
      key: required('LF_SUPABASE_STORAGE_KEY'),
      grantSecret: required('LF_MEDIA_GRANT_SECRET'),
      origin: origin ?? required('LF_PUBLIC_GATEWAY_ORIGIN'),
      uploadSeconds,
    });
  }
  return createS3Storage(worker, uploadSeconds);
}

function createS3Storage(worker: boolean, uploadSeconds: number) {
  const bucket = required('LF_S3_BUCKET');
  const endpoint = required('LF_S3_ENDPOINT');
  const publicEndpoint = new URL(required('LF_S3_PUBLIC_ENDPOINT'));
  if (publicEndpoint.protocol !== 'https:' || publicEndpoint.href !== publicEndpoint.origin + '/') {
    throw new Error('LF_S3_PUBLIC_ENDPOINT must be an HTTPS origin');
  }
  const config = {
    credentials: {
      accessKeyId: required(worker ? 'LF_S3_WORKER_ACCESS_KEY' : 'LF_S3_ACCESS_KEY'),
      secretAccessKey: required(worker ? 'LF_S3_WORKER_SECRET_KEY' : 'LF_S3_SECRET_KEY'),
    },
    region: process.env.LF_S3_REGION ?? 'us-east-1',
    forcePathStyle: true,
    maxAttempts: 1,
  };
  const internal = new S3Client({ ...config, endpoint });
  const external = new S3Client({ ...config, endpoint: publicEndpoint.href });
  const timeout = () => ({ abortSignal: AbortSignal.timeout(4000) });

  async function read(key: string, limit: number, version?: string) {
    const { Body } = await internal.send(new GetObjectCommand({
      Bucket: bucket, Key: key, VersionId: version,
    }), timeout());
    if (!Body || !('destroy' in Body)) throw new Error('Expected a Node.js object stream');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of Body) {
      size += chunk.length;
      if (size > limit) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  }

  return {
    kind: 's3' as const,
    uploadEndpoint: new URL(bucket, publicEndpoint).href,
    close() {
      internal.destroy();
      external.destroy();
    },
    async ready() {
      await internal.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'uploads/', MaxKeys: 1 }), { abortSignal: AbortSignal.timeout(1500) });
    },
    async upload(image: ImageObject, availableUntil: Date) {
      const expires = Math.min(uploadSeconds, Math.floor((+availableUntil - Date.now()) / 1000));
      if (expires < 1) return null;
      const post = await createPresignedPost(external, {
        Bucket: bucket,
        Key: image.object_key,
        Expires: expires,
        Fields: { 'Content-Type': image.content_type, 'x-amz-meta-sha256': image.sha256 },
        Conditions: [['content-length-range', image.size_bytes, image.size_bytes]],
      });
      const { expiration } = JSON.parse(Buffer.from(post.fields.Policy, 'base64').toString('utf8'));
      return { fields: post.fields, url: post.url, expiration: new Date(expiration as string) };
    },
    async confirmVersion(image: ImageObject, claimed?: string) {
      try {
        const head = await internal.send(new HeadObjectCommand({
          Bucket: bucket, Key: image.object_key, VersionId: claimed,
        }), timeout());
        if (!head.VersionId || head.VersionId === 'null' || (claimed && head.VersionId !== claimed) ||
          head.ContentLength !== image.size_bytes || head.ContentType !== image.content_type ||
          head.Metadata?.sha256 !== image.sha256) return null;
        return head.VersionId;
      } catch (error) {
        if (error instanceof S3ServiceException && [400, 404].includes(error.$metadata.httpStatusCode ?? 0)) return null;
        throw error;
      }
    },
    async readSource(image: ImageObject, sourceVersion: string) {
      const data = await read(image.object_key, image.size_bytes, sourceVersion);
      return data?.length === image.size_bytes && createHash('sha256').update(data).digest('hex') === image.sha256
        ? data : null;
    },
    async writeAvatar(key: string, data: Buffer) {
      await internal.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: data, ContentType: 'image/webp', CacheControl: 'no-store',
      }), timeout());
    },
    readAvatar(key: string) {
      return read(key, 2_000_000);
    },
    signPostPreview(key: string, contentType: string, availableUntil: Date, version?: string) {
      const expiresIn = Math.min(60, Math.floor((+availableUntil - Date.now()) / 1000));
      if (expiresIn < 1) return null;
      return getSignedUrl(external, new GetObjectCommand({
        Bucket: bucket, Key: key, VersionId: version,
        ResponseCacheControl: 'private, no-store', ResponseContentType: contentType,
      }), { expiresIn });
    },
    async removeVersions(prefix: string, exact: boolean) {
      let keyMarker: string | undefined;
      let versionMarker: string | undefined;
      do {
        const page = await internal.send(new ListObjectVersionsCommand({
          Bucket: bucket, Prefix: prefix, MaxKeys: 100, KeyMarker: keyMarker, VersionIdMarker: versionMarker,
        }), timeout());
        for (const entry of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]) {
          if (!entry.Key || !entry.VersionId || (exact ? entry.Key !== prefix : !entry.Key.startsWith(prefix))) continue;
          await internal.send(new DeleteObjectCommand({
            Bucket: bucket, Key: entry.Key, VersionId: entry.VersionId,
          }), timeout());
        }
        keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
        versionMarker = page.NextVersionIdMarker;
      } while (keyMarker);
    },
    async preview(image: ImageObject, availableUntil: Date) {
      const object = { Bucket: bucket, Key: image.object_key };
      const options = { abortSignal: AbortSignal.timeout(4000) };
      try {
        const head = await internal.send(new HeadObjectCommand(object), options);
        if (!head.VersionId || head.VersionId === 'null' || head.ContentLength !== image.size_bytes ||
            head.ContentType !== image.content_type || head.Metadata?.sha256 !== image.sha256) return null;

        // Validate and sign one immutable version even when the POST is replayed.
        const version = { ...object, VersionId: head.VersionId };
        const { Body } = await internal.send(new GetObjectCommand(version), options);
        if (!Body || !('destroy' in Body)) throw new Error('Expected a Node.js object stream');
        const hash = createHash('sha256');
        let bytes = 0;
        for await (const chunk of Body) {
          bytes += chunk.length;
          if (bytes > image.size_bytes) return null;
          hash.update(chunk);
        }
        if (bytes !== image.size_bytes || hash.digest('hex') !== image.sha256) return null;

        const expiresIn = Math.min(60, Math.floor((+availableUntil - Date.now()) / 1000));
        if (expiresIn < 1) return null;
        return getSignedUrl(external, new GetObjectCommand({
          ...version, ResponseCacheControl: 'private, no-store',
          ResponseContentType: image.content_type,
        }), { expiresIn });
      } catch (error) {
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) return null;
        throw error;
      }
    },
  };
}
