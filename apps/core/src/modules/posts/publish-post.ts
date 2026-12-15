import { randomUUID } from 'node:crypto';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import { sampleCampusGeo, validatePostLocation } from '@lost-found/post-rules/geo';
import { foundPublicDescription, maskText, publishableText } from '@lost-found/post-rules/text';
import { api } from '../../shared/http/http.js';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { bodyRecord, requiredText } from '../../shared/input.js';
import { draftQuestionWarnings } from './draft-question-warnings.js';
import { currentDraftReview, draftPhotos, draftQuestions, ownDraft } from './draft-store.js';
import { postPhoto, privatePostPhoto, type PostStorage } from './post-photos.js';
import { lostSearchWindow } from './lost-expiry.js';
import { approvedDocumentRenditions } from '../documents/reviews.js';

export async function publishPost(context: SessionContext, draftId: string, body: unknown, origin: string, storage?: PostStorage) {
  const draft = await ownDraft(context, draftId, true);
  const input = bodyRecord(body, ['textReviewId']);
  const { client } = context;
  const isFound = draft.type === 'found';
  const location = validatePostLocation(draft.type, draft.location, sampleCampusGeo);
  if (!location) throw new OperationError(422, 'location', 'LOCATION_REQUIRED');
  const saved = isFound ? await draftQuestions(client, draft.draft_id) : [];
  if (isFound && (!saved.length || saved.length > 3)) {
    throw new OperationError(422, 'verificationQuestions', 'INVALID_VERIFICATION_QUESTIONS');
  }
  if (isFound && input.textReviewId === undefined) {
    throw new OperationError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
  }
  if (isFound && !draft.photo_ids.length) {
    throw new OperationError(422, 'photoUploadIds', 'PHOTO_REQUIRED');
  }
  const review = input.textReviewId === undefined ? undefined : await currentDraftReview(
    client, draft, requiredText(input.textReviewId, 'textReviewId', 1, 128), isFound ? 409 : 404,
  ).catch((error: unknown) => {
    if (error instanceof OperationError && error.status === 404) throw new OperationError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
    throw error;
  });
  if (isFound && (!review || !review.publishable || !publishableText(review.titlePreview, review.descriptionPreview, true) || (review.publicLocationLabelPreview !== null && maskText(review.publicLocationLabelPreview) !== review.publicLocationLabelPreview))) {
    throw new OperationError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
  }
  const attached = await draftPhotos(client, draft, true);
  const byId = new Map(attached.map(photo => [photo.upload_id, photo]));
  const approved = isDocumentCategory(draft.category_id) && draft.photo_ids.length
    ? await approvedDocumentRenditions(client, context.accountId, draft.photo_ids) : null;
  const renditions = draft.photo_ids.map(imageId => {
    const photo = byId.get(imageId);
    if (photo?.status !== 'ready' || !photo.rendition_key || (isFound && photo.public_clues === null)) {
      throw new OperationError(422, 'photoUploadIds', 'PHOTOS_NOT_READY');
    }
    return { imageId, key: approved?.get(imageId) ?? photo.rendition_key };
  });
  if (attached.length !== draft.photo_ids.length) {
    throw new OperationError(422, 'photoUploadIds', 'PHOTOS_NOT_READY');
  }
  const title = isFound && review ? review.titlePreview : draft.title;
  const description = isFound && review ? foundPublicDescription(review.descriptionPreview) : draft.description;
  const postId = randomUUID();
  const locationPath = `${api}/me/posts/${postId}`;
  const responsePhotos = await Promise.all(renditions.map(photo => isFound
    ? postPhoto(origin, postId, photo.imageId)
    : privatePostPhoto(storage, photo.imageId, photo.key, context.expiresAt)));
  const now = new Date();
  if (context.expiresAt <= now) throw new OperationError(401);
  const point = location.location.kind === 'point' ? location.location.point : location.location.center;
  const radius = location.location.kind === 'circle' ? location.location.radiusM : null;
  if (isFound && review) {
    const warnings = draftQuestionWarnings(draft, review, saved, attached.flatMap(photo => photo.public_clues ?? []));
    await client.query('UPDATE public.draft_text_reviews SET warning_count = $2 WHERE review_id = $1',
      [review.reviewId, warnings.length]);
  }
  await client.query(`INSERT INTO public.posts
    (post_id, type, title, description, category_id, area_id, occurred_at, published_at, status, visibility,
     author_display_name, share_url, custody, author_account_id, private_note, occurred_until, public_location_label)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', 'visible',
    COALESCE((SELECT display_name FROM public.personal_profiles WHERE account_id = $9), 'Thành viên'), $10, $11, $9, $12, $13, $14)`,
    [postId, draft.type, title, description, draft.category_id, location.areaId,
      draft.occurred_at, now, context.accountId, origin + (isFound ? `${api}/posts/${postId}` : locationPath),
      draft.custody, draft.private_note, draft.occurred_until, isFound ? review?.publicLocationLabelPreview ?? null : null]);
  await client.query(`INSERT INTO public.published_post_locations
    (post_id, post_type, latitude, longitude, radius_m, campus_version) VALUES ($1, $2, $3, $4, $5, $6)`,
    [postId, draft.type, point.latitude, point.longitude, radius, location.campusVersion]);
  if (isFound) await client.query(`INSERT INTO public.published_verification_questions (post_id, position, question_id, text)
    SELECT $2, position, question_id, text FROM public.draft_verification_questions WHERE draft_id = $1`, [draft.draft_id, postId]);
  for (const [index, photo] of renditions.entries()) {
    await client.query(`INSERT INTO public.published_post_photos (post_id, image_id, position, rendition_key)
      VALUES ($1, $2, $3, $4)`, [postId, photo.imageId, index + 1, photo.key]);
  }
  await client.query('INSERT INTO public.post_match_outbox (event_id, post_id, revision) VALUES ($1, $2, $3)',
    [randomUUID(), postId, draft.revision]);
  await client.query('UPDATE public.post_drafts SET published_post_id = $2, updated_at = $3 WHERE draft_id = $1',
    [draft.draft_id, postId, now]);
  return {
    postId, type: draft.type, title, description,
    categoryId: draft.category_id, areaId: location.areaId, ...(review?.publicLocationLabelPreview && { publicLocationLabel: review.publicLocationLabelPreview }), occurredAt: draft.occurred_at,
    ...(draft.occurred_until && { occurredUntil: draft.occurred_until }),
    ...(!isFound && { lostSearchExpiresAt: new Date(+draft.occurred_at + lostSearchWindow) }),
    publishedAt: now, status: 'open', visibility: 'visible', newClaimCount: 0, newResponseCount: 0,
    acceptedInteractionId: null, photos: responsePhotos,
    ...(draft.custody && { custody: draft.custody }),
    ...(draft.private_note !== null && { privateNote: draft.private_note }),
  };
}
