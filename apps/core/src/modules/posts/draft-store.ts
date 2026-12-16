import type { PoolClient } from 'pg';
import { uuid } from '../../shared/uuid.js';
import { OperationError } from '../../shared/operation-error.js';
import { type DraftFields, type Question } from './draft-policy.js';

export type Draft = DraftFields & { draft_id: string; updated_at: Date; revision: number; published_post_id: string | null };
export type Review = {
  publicLocationLabelPreview: string | null; reviewId: string; titlePreview: string; descriptionPreview: string; mode: string; publishable: boolean; reviewedAt: Date;
};
export const reviewColumns = `review_id AS "reviewId", title_preview AS "titlePreview",
  description_preview AS "descriptionPreview", public_location_label_preview AS "publicLocationLabelPreview", mode, publishable, reviewed_at AS "reviewedAt"`;

export async function ownDraft(context: { client: PoolClient; accountId: string }, id: string, write: boolean, requiredType?: Draft['type']): Promise<Draft> {
  if (!uuid.test(id)) throw new OperationError(404);
  const { rows: [draft] } = await context.client.query<Draft>(`
    SELECT * FROM public.post_drafts WHERE draft_id = $1 AND account_id = $2 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [id, context.accountId]);
  if (!draft || (requiredType && draft.type !== requiredType)) throw new OperationError(404);
  if (write && draft.published_post_id) throw new OperationError(409);
  return draft;
}

export async function draftQuestions(client: PoolClient, draftId: string) {
  const { rows } = await client.query<Question>(`
    SELECT question_id AS "questionId", text FROM public.draft_verification_questions
    WHERE draft_id = $1 ORDER BY position`, [draftId]);
  return rows;
}

export async function draftPhotos(client: PoolClient, draft: Pick<Draft, 'draft_id' | 'photo_ids'>, lock = false) {
  const { rows } = await client.query<{ upload_id: string; rendition_key: string | null; status: string; public_clues: string[] | null }>(`
    SELECT upload_id, rendition_key, status, public_clues FROM public.draft_photo_uploads
    WHERE draft_id = $1 AND upload_id = ANY($2::text[]) ORDER BY upload_id ${lock ? 'FOR UPDATE' : ''}`,
    [draft.draft_id, draft.photo_ids]);
  return rows;
}

export async function currentDraftReview(client: PoolClient, draft: Draft, reviewId: string | undefined, stale = 409 as 409 | 404) {
  if (!reviewId || !uuid.test(reviewId)) throw new OperationError(404);
  const { rows: [review] } = await client.query<Review & { revision: number }>(`
    SELECT ${reviewColumns}, revision FROM public.draft_text_reviews
    WHERE draft_id = $1 AND review_id = $2`, [draft.draft_id, reviewId]);
  if (!review) throw new OperationError(404);
  if (review.revision !== draft.revision) throw new OperationError(stale);
  const { revision: _, ...view } = review;
  return view;
}
