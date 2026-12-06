import { gateway, gatewayFetch, gatewayMode } from './identity-api';
import { ImageUploadError, imageFailure, readPhoto, uploadImage, uploadStatus, type PendingPhoto } from './image-upload';
import type { components } from './profile-api.generated';

type Schemas = components['schemas'];
export type Profile = Schemas['MyProfile'];
export type ProfileUpdate = Schemas['ProfileUpdate'];

export class ProfileError extends Error {
  constructor(readonly status: number, message: string, readonly field?: string, readonly retryAfter?: number) {
    super(message);
  }
}

async function request(path: string, accessToken: string, signal: AbortSignal, method = 'GET', data?: object) {
  const response = await gatewayFetch(gateway(path), {
    method, signal, headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json, application/problem+json',
      ...(data ? { 'Content-Type': 'application/json' } : {}) },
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

export async function prepareAvatar(token: string, selected: PendingPhoto, signal: AbortSignal) {
  try {
    if (gatewayMode === 'offline') {
      await readPhoto(selected.uri, signal);
      const { saveLocalPhoto } = await import('./offline/media');
      return (await saveLocalPhoto(token, null, selected.uri, signal)).uploadId;
    }
    let photo = await uploadImage(token, signal, selected);
    const deadline = Date.now() + 120_000;
    while ((photo.status === 'processing' || photo.status === 'pendingUpload') && !signal.aborted && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      if (signal.aborted) throw new ProfileError(0, 'Đã dừng tải ảnh.');
      photo = await uploadStatus(token, signal, photo.uploadId);
    }
    if (photo.status === 'ready') return photo.uploadId;
    const failure = imageFailure(photo.status);
    const canRetry = photo.status === 'expired' || !failure;
    throw new ProfileError(canRetry ? 0 : 422, failure ?? 'Ảnh đại diện chưa xử lý xong. Hãy thử lại.');
  } catch (error) {
    if (error instanceof ImageUploadError) throw new ProfileError(error.status, error.message);
    throw error;
  }
}
