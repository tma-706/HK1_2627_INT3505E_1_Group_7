import { digest, CryptoDigestAlgorithm } from 'expo-crypto';
import { File } from 'expo-file-system';
import { fetch as uploadFetch } from 'expo/fetch';
import { gateway } from './identity-api';
import type { MyPost } from './my-posts-api';
import type { components } from './found-post-api.generated';

type Schemas = components['schemas'];
export type Draft = Schemas['PostDraft'];
export type FoundInput = Extract<Schemas['PostDraftCreate'], { type: 'found' }>;
export type LostInput = Extract<Schemas['PostDraftCreate'], { type: 'lost' }>;
export type UploadStatus = Schemas['UploadStatus'];
export type Review = Schemas['TextRedactionReview'];
export type Region = Schemas['RedactionRegion'];
export type VerificationQuestions = Schemas['VerificationQuestions']['questions'];
export type QuestionSuggestions = Schemas['QuestionSuggestionResult'];
export type QuestionTarget = { kind: 'draft' | 'post'; id: string };

export class FoundPostError extends Error {
  constructor(readonly status: number, readonly field?: string, message = 'Thao tác báo nhặt chưa hoàn tất.',
    readonly code?: string) {
    super(message);
  }
}

export function postDraftApi(token: string, signal: AbortSignal) {
  async function request<T>(path: string, method = 'GET', body?: unknown, idempotencyKey?: string): Promise<T> {
    const response = await fetch(gateway(path), {
      method, signal, cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const result: Schemas['Problem'] | null = await response.json().catch(() => null);
      throw new FoundPostError(response.status, result?.errors?.[0]?.field, undefined, result?.code);
    }
    return response.json();
  }
  const draftPath = (id: string) => 'post-drafts/' + encodeURIComponent(id);
  const questionPath = (target: QuestionTarget) => target.kind === 'draft'
    ? draftPath(target.id) : 'posts/' + encodeURIComponent(target.id);
  const uploadPath = (id: string) => 'uploads/' + encodeURIComponent(id);
  const reviewPath = (draft: string, review: string) => draftPath(draft) + '/text-redaction-reviews/' + encodeURIComponent(review);
  return {
    create: (input: FoundInput | LostInput) => request<Draft>('post-drafts', 'POST', input),
    draft: (id: string) => request<Draft>(draftPath(id)),
    update: (id: string, input: Schemas['PostDraftUpdate']) => request<Draft>(draftPath(id), 'PATCH', input),
    readQuestions: async (target: QuestionTarget) => target.kind === 'draft'
      ? (await request<Draft>(draftPath(target.id))).verificationQuestions
      : (await request<Schemas['VerificationQuestions']>(questionPath(target) + '/verification-questions')).questions,
    writeQuestions: (target: QuestionTarget, questions: string[]) =>
      request<Schemas['VerificationQuestions']>(questionPath(target) + '/verification-questions', 'PUT', { questions }),
    suggestQuestions: (target: QuestionTarget) =>
      request<QuestionSuggestions>(questionPath(target) + '/verification-question-suggestions', 'POST'),
    reviewText: (draft: Draft) => request<Review>(draftPath(draft.draftId) + '/text-redaction-reviews', 'POST',
      { title: draft.title, description: draft.description }),
    review: (id: string, review: string) => request<Review>(reviewPath(id, review)),
    editReview: (id: string, review: string, input: Schemas['RedactedTextWrite']) =>
      request<Review>(reviewPath(id, review) + '/manual-redaction', 'PUT', input),
    originalText: (id: string, review: string) =>
      request<{ title: string; description: string }>(reviewPath(id, review) + '/original-text'),
    publish: (id: string, textReviewId?: string) =>
      request<MyPost>(draftPath(id) + '/publications', 'POST', textReviewId === undefined ? {} : { textReviewId }),
    photo: (id: string) => request<UploadStatus>(uploadPath(id)),
    maskPhoto: (id: string, regions: Region[]) => request<UploadStatus>(uploadPath(id) + '/redaction-regions', 'PUT', { regions }),
    async uploadPhoto(draftId: string, uri: string, key: string) {
      const file = new File(uri);
      const contentType = file.type;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || file.size < 1 || file.size > 10_000_000) {
        throw new FoundPostError(422, 'photos', 'Chọn ảnh JPEG, PNG hoặc WebP dưới 10 MB.');
      }
      const bytes = Uint8Array.from(await file.bytes());
      if (!bytes.length || bytes.length > 10_000_000) throw new FoundPostError(422, 'photos', 'Ảnh vượt giới hạn dung lượng.');
      const hash = await digest(CryptoDigestAlgorithm.SHA256, bytes);
      const sha256 = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
      const grant = await request<Schemas['UploadGrant']>(draftPath(draftId) + '/uploads', 'POST',
        { contentType, sizeBytes: bytes.length, sha256 }, key);
      let status = await request<UploadStatus>(uploadPath(grant.uploadId));
      if (status.status !== 'pendingUpload') return status;
      if (new URL(grant.uploadUrl).protocol !== 'https:') throw new FoundPostError(503, 'photos');
      const form = new FormData();
      for (const [key, value] of Object.entries(grant.formFields)) form.append(key, value);
      form.append('file', file);
      const upload = await uploadFetch(grant.uploadUrl, { method: 'POST', body: form, signal, redirect: 'error' });
      if (!upload.ok) throw new FoundPostError(upload.status, 'photos', 'Chưa tải được ảnh.');
      const objectVersion = upload.headers.get('x-amz-version-id');
      try {
        status = await request<UploadStatus>(uploadPath(grant.uploadId) + '/confirmations', 'POST', objectVersion ? { objectVersion } : {});
      } catch (error) {
        const observed = await request<UploadStatus>(uploadPath(grant.uploadId));
        if (observed.status === 'pendingUpload') throw error;
        status = observed;
      }
      return status;
    },
  };
}

export const foundPostApi = postDraftApi;
