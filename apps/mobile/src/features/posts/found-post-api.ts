import { randomUUID } from 'expo-crypto';
import { gateway, gatewayFetch } from '../../shared/api/gateway';
import { ImageUploadError, imageFailure, uploadImage, type PendingPhoto } from '../media/image-upload';
import type { MyPost } from './my-posts-api';
import type { components } from './found-post-api.generated';

type Schemas = components['schemas'];
export type Draft = Schemas['PostDraft'];
export type FoundInput = Extract<Schemas['PostDraftCreate'], { type: 'found' }>;
export type LostInput = Extract<Schemas['PostDraftCreate'], { type: 'lost' }>;
export type UploadStatus = Schemas['UploadStatus'];
export type Review = Schemas['TextRedactionReview'];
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
    const response = await gatewayFetch(gateway(path), {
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
      request<{ title: string; description: string; publicLocationLabel?: string }>(reviewPath(id, review) + '/original-text'),
    publish: (id: string, textReviewId?: string) =>
      request<MyPost>(draftPath(id) + '/publications', 'POST', textReviewId === undefined ? {} : { textReviewId }),
    photo: (id: string) => request<UploadStatus>(uploadPath(id)),
    redactPhoto: (id: string) => request<Schemas['DocumentProcessing']>(uploadPath(id) + '/redaction-jobs', 'POST', {}),
    approvePhoto: (id: string, jobId: string) => request<Schemas['DocumentProcessing']>(uploadPath(id) + '/redaction-approvals', 'POST', { jobId }),
    matchSuggestions: (id: string) => request<Schemas['DocumentMatchSuggestions']>('me/posts/' + encodeURIComponent(id) + '/match-suggestions'),
    async uploadPhoto(draftId: string, photo: PendingPhoto) {
      try {
        const status = await uploadImage(token, signal, photo, draftId);
        const failure = imageFailure(status.status);
        if (failure) {
          photo.remote = undefined;
          photo.key = randomUUID();
          throw new ImageUploadError(422, failure);
        }
        return status;
      } catch (error) {
        throw new FoundPostError(error instanceof ImageUploadError ? error.status : 0, 'photos',
          error instanceof ImageUploadError ? error.message : 'Chưa lưu được ảnh. Hãy thử lại hoặc chọn ảnh khác.');
      }
    },
  };
}

export const foundPostApi = postDraftApi;
