import { questionWarnings, type Question } from '@lost-found/post-rules/text';
import type { Draft, Review } from './draft-store.js';

export function draftQuestionWarnings(draft: Draft, review: Review, saved: Question[], photoClues: string[]) {
  return questionWarnings(saved, { title: review.titlePreview, description: review.descriptionPreview,
    occurredAt: draft.occurred_at.toISOString(), areaId: draft.area_id ?? '', custody: draft.custody ?? '', photos: photoClues, publicLocationLabel: review.publicLocationLabelPreview });
}
