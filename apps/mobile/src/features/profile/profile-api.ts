import { File } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { describeUpload, sendUpload } from '../../api/core-upload';
import { gateway, gatewayFetch } from '../../api/gateway';
import type { components } from './profile-api.generated';

type Schemas = components['schemas'];
export type Profile = Schemas['MyProfile'];
export type ProfileUpdate = Schemas['ProfileUpdate'];

export class ProfileError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string, readonly retryAfter?: number) {
    super(message);
  }
}

async function request(path: string, accessToken: string, signal: AbortSignal, method = 'GET', data?: object, key?: string) {
  const response = await gatewayFetch(gateway(path), {
    method, signal, headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json, application/problem+json',
      ...(data ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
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

export async function prepareAvatar(token: string, uri: string, signal: AbortSignal) {
  const file = new File(uri);
  const contentType = file.type;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    throw new ProfileError(400, 'Chọn ảnh JPEG, PNG hoặc WebP.');
  }
  if (file.size < 1 || file.size > 10_000_000) throw new ProfileError(422, 'Ảnh phải có dung lượng từ 1 byte đến 10 MB.');
  const grant: Schemas['UploadGrant'] = await (await request('me/uploads', token, signal, 'POST',
    { purpose: 'avatar', ...await describeUpload(file) }, randomUUID())).json();
  const uploaded = await sendUpload(file, grant, signal);
  if (!uploaded.ok) throw new ProfileError(uploaded.status, 'Chưa tải được ảnh. Hãy chọn lại ảnh.');
  const objectVersion = uploaded.headers.get('x-amz-version-id');
  const path = `uploads/${encodeURIComponent(grant.uploadId)}`;
  let status: Schemas['UploadStatus'] = await (await request(path + '/confirmations', token, signal, 'POST',
    objectVersion ? { objectVersion } : {})).json();
  const deadline = Date.now() + 120_000;
  while ((status.status === 'pendingUpload' || status.status === 'processing') && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    signal.throwIfAborted();
    status = await (await request(path, token, signal)).json();
  }
  if (status.status !== 'ready') throw new ProfileError(422, 'Ảnh đại diện chưa xử lý xong. Hãy chọn lại ảnh.');
  return grant.uploadId;
}
