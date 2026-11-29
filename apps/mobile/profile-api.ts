import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { fetch as uploadFetch } from 'expo/fetch';
import { gateway } from './identity-api';
import type { components } from './profile-api.generated';

type Schemas = components['schemas'];
export type Profile = Schemas['MyProfile'];
export type ProfileUpdate = Schemas['ProfileUpdate'];
type UploadStatus = Schemas['UploadStatus'];

export class ProfileError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string, readonly retryAfter?: number) {
    super(message);
  }
}

async function request(path: string, accessToken: string, signal: AbortSignal, method = 'GET', data?: object, idempotencyKey?: string) {
  const response = await fetch(gateway(path), {
    method, signal, headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json, application/problem+json',
      ...(data ? { 'Content-Type': 'application/json' } : {}), ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (response.ok) return response;
  const problem = await response.json().catch(() => null) as Schemas['Problem'] | null;
  throw new ProfileError(response.status, problem?.errors?.[0]?.message ?? problem?.title ?? 'Thao tác chưa hoàn tất.',
    problem?.errors?.[0]?.field, Number(response.headers.get('Retry-After')) || undefined);
}

export async function loadProfile(token: string, signal: AbortSignal): Promise<Profile> {
  return (await request('me/profile', token, signal)).json();
}

export async function saveProfile(token: string, patch: ProfileUpdate, signal: AbortSignal): Promise<Profile> {
  return (await request('me/profile', token, signal, 'PATCH', patch)).json();
}

export async function changePassword(token: string, body: Schemas['PasswordChange'], signal: AbortSignal) {
  await request('me/password', token, signal, 'PUT', body);
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new Error('Đã dừng theo dõi.')); };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 350);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export async function prepareAvatar(token: string, uri: string, signal: AbortSignal) {
  const file = new File(uri);
  const contentType = file.type;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    throw new ProfileError(400, 'Chọn ảnh JPEG, PNG hoặc WebP.');
  }
  if (file.size < 1 || file.size > 10_000_000) throw new ProfileError(422, 'Ảnh phải có dung lượng từ 1 byte đến 10 MB.');
  const fileBytes = Uint8Array.from(await file.bytes());
  if (fileBytes.length < 1 || fileBytes.length > 10_000_000) throw new ProfileError(422, 'Ảnh vượt giới hạn dung lượng.');
  const hash = await digest(CryptoDigestAlgorithm.SHA256, fileBytes);
  const sha256 = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  const grant: Schemas['UploadGrant'] = await (await request('me/uploads', token, signal, 'POST',
    { purpose: 'avatar', contentType, sizeBytes: fileBytes.length, sha256 }, randomUUID())).json();
  if (new URL(grant.uploadUrl).protocol !== 'https:') throw new Error('Địa chỉ tải ảnh không hợp lệ.');
  const form = new FormData();
  for (const [key, value] of Object.entries(grant.formFields)) form.append(key, value);
  form.append('file', file);
  const uploaded = await uploadFetch(grant.uploadUrl, { method: 'POST', body: form, signal, redirect: 'error' });
  if (!uploaded.ok) throw new ProfileError(uploaded.status, 'Chưa tải được ảnh. Hãy chọn lại ảnh.');
  const objectVersion = uploaded.headers.get('x-amz-version-id');
  const path = `uploads/${encodeURIComponent(grant.uploadId)}`;
  let status: UploadStatus = await (await request(`${path}/confirmations`, token, signal, 'POST',
    objectVersion ? { objectVersion } : {})).json();
  const deadline = Date.now() + 120_000;
  while ((status.status === 'processing' || status.status === 'pendingUpload') && Date.now() < deadline) {
    await pause(signal);
    status = await (await request(path, token, signal)).json();
  }
  if (status.status !== 'ready') throw new ProfileError(422,
    status.status === 'rejected' ? 'Ảnh không hợp lệ hoặc đã bị hỏng. Hãy chọn ảnh khác.' : 'Ảnh chưa sẵn sàng. Hãy chọn lại ảnh.');
  return grant.uploadId;
}
