import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { gateway, gatewayFetch } from './identity-api';
import type { components } from './found-post-api.generated';

type UploadGrant = components['schemas']['UploadGrant'];
type UploadStatus = components['schemas']['UploadStatus'];
type MediaStep = 'xin lượt tải ảnh' | 'xác nhận ảnh' | 'kiểm tra trạng thái ảnh';

export class ImageUploadError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type PendingPhoto = {
  uri: string;
  key: string;
  remote?: { grant: UploadGrant; sha256: string; receipt?: { objectVersion?: string } };
  local?: UploadStatus;
};

export function selectPhoto(uri: string): PendingPhoto {
  return { uri, key: randomUUID() };
}

export async function readPhoto(uri: string, signal: AbortSignal) {
  if (signal.aborted) throw new ImageUploadError(0, 'Đã dừng tải ảnh.');
  const limit = 10_000_000;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const file = new File(uri);
    if (file.size > limit) throw new ImageUploadError(422, 'Mỗi ảnh tối đa 10 MB.');
    bytes = await file.bytes();
  } catch (error) {
    if (error instanceof ImageUploadError) throw error;
    throw new ImageUploadError(422, 'Không đọc được tệp ảnh. Hãy chọn lại ảnh.');
  }
  if (signal.aborted) throw new ImageUploadError(0, 'Đã dừng tải ảnh.');
  if (bytes.length > limit) throw new ImageUploadError(422, 'Mỗi ảnh tối đa 10 MB.');
  const matches = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);
  if (matches([0xff, 0xd8, 0xff])) return { bytes, contentType: 'image/jpeg', filename: 'photo.jpg' };
  if (matches([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { bytes, contentType: 'image/png', filename: 'photo.png' };
  }
  if (matches([0x52, 0x49, 0x46, 0x46]) && matches([0x57, 0x45, 0x42, 0x50], 8)) {
    return { bytes, contentType: 'image/webp', filename: 'photo.webp' };
  }
  throw new ImageUploadError(422, 'Chọn ảnh JPEG, PNG hoặc WebP hợp lệ.');
}

async function mediaRequest<T>(token: string, signal: AbortSignal, step: MediaStep, path: string, body?: object,
  key?: string): Promise<T> {
  const interrupted = () => new ImageUploadError(0, `Mất kết nối khi ${step}. Hãy thử lại.`);
  const response = await gatewayFetch(gateway(path), {
    method: body === undefined ? 'GET' : 'POST',
    signal,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, application/problem+json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(key && { 'Idempotency-Key': key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw interrupted(); });
  if (response.ok) return response.json().catch(() => { throw interrupted(); });
  const problem: components['schemas']['Problem'] | null = await response.json().catch(() => null);
  if (response.status === 404 && !problem?.code) {
    throw new ImageUploadError(503, 'Máy chủ hiện chưa bật dịch vụ ảnh. Các thay đổi đang nhập vẫn được giữ.');
  }
  const message = problem?.errors?.[0]?.code === 'PHOTO_LIMIT_REACHED' ? 'Bản nháp đã hết lượt tải ảnh. Hãy gỡ ảnh không dùng hoặc chờ lượt cũ hết hạn.'
    : response.status === 422 ? `Dữ liệu ảnh bị từ chối khi ${step}. Hãy kiểm tra ảnh và thử lại.`
    : response.status === 429 ? 'Có quá nhiều yêu cầu tải ảnh. Hãy thử lại sau.'
    : response.status === 507 ? 'Kho ảnh đã hết dung lượng. Hãy thử lại sau.'
    : `Chưa thể ${step}. Hãy thử lại.`;
  throw new ImageUploadError(response.status, message);
}

export function uploadStatus(token: string, signal: AbortSignal, id: string) {
  return mediaRequest<UploadStatus>(token, signal, 'kiểm tra trạng thái ảnh', 'uploads/' + encodeURIComponent(id));
}

async function sendPhoto(grant: UploadGrant, image: Awaited<ReturnType<typeof readPhoto>>, signal: AbortSignal) {
  const url = new URL(grant.uploadUrl);
  if (url.protocol !== 'https:' || url.username || url.password || grant.method !== 'POST') {
    throw new ImageUploadError(502, 'Địa chỉ kho ảnh không hợp lệ.');
  }
  // Expo's multipart encoder accepts file-like parts with a bytes() method.
  // Keep the same bytes for the signature and the multipart file part.
  const form = new FormData();
  for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
  const file = { name: image.filename, type: image.contentType, bytes: async () => image.bytes };
  form.append('file', file as unknown as Blob);
  const response = await fetch(url.href, { method: 'POST', body: form, signal, redirect: 'error', credentials: 'omit' })
    .catch(() => { throw new ImageUploadError(0, 'Mất kết nối với kho ảnh. Hãy thử lại.'); });
  if (!response.ok) {
    if (response.status === 413) throw new ImageUploadError(422, 'Kho ảnh từ chối do tệp quá lớn.');
    if (response.status === 507) throw new ImageUploadError(507, 'Kho ảnh đã hết dung lượng. Hãy thử lại sau.');
    throw new ImageUploadError(502, 'Không gửi được tệp đến kho ảnh. Hãy thử lại.');
  }
  const objectVersion = response.headers.get('x-amz-version-id');
  return objectVersion ? { objectVersion } : {};
}

export async function uploadImage(token: string, signal: AbortSignal, photo: PendingPhoto, draftId?: string) {
  let attempt = photo.remote;
  if (attempt) {
    const status = await uploadStatus(token, signal, attempt.grant.uploadId);
    const expiresAt = attempt.receipt ? attempt.grant.confirmationExpiresAt : attempt.grant.uploadExpiresAt;
    if (status.status === 'expired' ||
      (status.status === 'pendingUpload' && Date.parse(expiresAt) <= Date.now())) {
      photo.remote = undefined;
      attempt = undefined;
      photo.key = randomUUID();
    } else if (status.status !== 'pendingUpload') {
      return status;
    }
  }

  const image = attempt?.receipt ? undefined : await readPhoto(photo.uri, signal);
  if (image) {
    const hash = await digest(CryptoDigestAlgorithm.SHA256, image.bytes);
    const sha256 = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    if (attempt && attempt.sha256 !== sha256) {
      throw new ImageUploadError(422, 'Nội dung ảnh đã thay đổi. Hãy chọn lại ảnh.');
    }
    if (!attempt) {
      const path = draftId ? 'post-drafts/' + encodeURIComponent(draftId) + '/uploads' : 'me/uploads';
      const grant = await mediaRequest<UploadGrant>(token, signal, 'xin lượt tải ảnh', path, {
        ...(!draftId && { purpose: 'avatar' }), contentType: image.contentType, sizeBytes: image.bytes.length, sha256,
      }, photo.key);
      photo.remote = attempt = { grant, sha256 };
    }
  }
  if (!attempt) throw new ImageUploadError(502, 'Chưa nhận được lượt tải ảnh.');
  if (!attempt.receipt) {
    if (!image) throw new ImageUploadError(422, 'Không đọc được tệp ảnh. Hãy chọn lại ảnh.');
    attempt.receipt = await sendPhoto(attempt.grant, image, signal);
  }

  try {
    return await mediaRequest<UploadStatus>(token, signal, 'xác nhận ảnh',
      'uploads/' + encodeURIComponent(attempt.grant.uploadId) + '/confirmations', attempt.receipt);
  } catch (error) {
    // A lost response can mean the confirmation committed while the phone disconnected.
    if (signal.aborted || !(error instanceof ImageUploadError) || [401, 403, 404].includes(error.status)) throw error;
    const status = await uploadStatus(token, signal, attempt.grant.uploadId).catch(() => undefined);
    if (status && status.status !== 'pendingUpload') return status;
    if (error.status === 422) attempt.receipt = undefined;
    throw error;
  }
}

export function imageFailure(status: UploadStatus['status']) {
  switch (status) {
    case 'rejected': return 'Tệp ảnh bị từ chối khi xử lý. Hãy chọn ảnh khác.';
    case 'expired': return 'Lượt tải ảnh đã hết hạn. Hãy thử lại.';
    case 'failed': return 'Xử lý ảnh thất bại. Hãy thử lại hoặc chọn ảnh khác.';
    default: return undefined;
  }
}
