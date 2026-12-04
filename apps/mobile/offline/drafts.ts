import { randomUUID } from 'expo-crypto';
import { sampleCampusGeo, validatePostLocation } from '@lost-found/post-rules/geo';
import { maskText, publishableText, questionWarnings } from '@lost-found/post-rules/text';
import type { Draft, Review } from '../found-post-api';
import type { MyPost } from '../my-posts-api';
import type { MediaRow } from './media';
import { readQuestions, suggestQuestions } from './questions';
import { OfflineError, reply, row, text, type Context, type Input } from './request';
import { offlineDb } from './storage';

type DraftRow = { revision: number; data: string };
type ReviewRow = { data: string; revision: number };

function date(input: unknown, field: string) {
  if (typeof input !== 'string' || !Number.isFinite(Date.parse(input))) throw new OfflineError(400, field);
  return new Date(input).toISOString();
}

function photosFor(draft: Draft, owner: string) {
  return draft.photoUploadIds.map(id => row(offlineDb().getFirstSync<MediaRow>(
    'SELECT * FROM media WHERE id = ? AND draft_id = ? AND owner = ?', id, draft.draftId, owner,
  )));
}

function writeDraft(input: Input, owner: string, previous?: DraftRow) {
  const before: Draft | undefined = previous && JSON.parse(previous.data);
  const type = before?.type ?? input.type;
  if (type !== 'found' && type !== 'lost') throw new OfflineError(400, 'type');
  const occurredAt = date(input.occurredAt === undefined ? before?.occurredAt : input.occurredAt, 'occurredAt');
  const occurredUntil = input.occurredUntil === undefined ? before?.occurredUntil : date(input.occurredUntil, 'occurredUntil');
  if (occurredUntil && (type !== 'lost' || occurredUntil < occurredAt)) throw new OfflineError(400, 'occurredUntil');
  const locationInput = input.location;
  const location = validatePostLocation(type, locationInput, sampleCampusGeo);
  if (locationInput != null && !location) throw new OfflineError(422, 'location');
  const custody = input.custody === undefined ? before?.custody : input.custody;
  if (type === 'found' && custody !== 'heldByFinder' && custody !== 'handedToAuthorities') throw new OfflineError(400, 'custody');
  const labelInput = input.publicLocationLabel === undefined ? before?.publicLocationLabel : input.publicLocationLabel;
  const publicLocationLabel = labelInput == null ? undefined : text(labelInput, 'publicLocationLabel', 100, true).trim() || undefined;
  const photoUploadIds = input.photoUploadIds === undefined ? before?.photoUploadIds ?? [] : input.photoUploadIds;
  if (!Array.isArray(photoUploadIds) || photoUploadIds.length > 5 || new Set(photoUploadIds).size !== photoUploadIds.length ||
      photoUploadIds.some(id => typeof id !== 'string')) throw new OfflineError(400, 'photoUploadIds');
  const note = input.privateNote === undefined ? before?.privateNote : input.privateNote;
  const draft: Draft = {
    draftId: before?.draftId ?? randomUUID(), type, title: text(input.title === undefined ? before?.title : input.title, 'title', 100),
    description: text(input.description === undefined ? before?.description : input.description, 'description', 2000),
    categoryId: 'uncategorized', occurredAt, occurredUntil,
    location: locationInput === undefined ? before?.location ?? null : location?.location ?? null,
    areaId: locationInput === undefined ? before?.areaId : location?.areaId,
    photoUploadIds, updatedAt: new Date().toISOString(), verificationQuestions: before?.verificationQuestions ?? [],
    ...(type === 'found' && (custody === 'heldByFinder' || custody === 'handedToAuthorities') &&
      { custody, publicLocationLabel, privateNote: note == null ? undefined : text(note, 'privateNote', 1000, true) }),
  };
  photosFor(draft, owner);
  if (previous) offlineDb().runSync('UPDATE drafts SET data = ?, revision = revision + 1 WHERE id = ?', JSON.stringify(draft), draft.draftId);
  else offlineDb().runSync('INSERT INTO drafts (id, owner, revision, data) VALUES (?, ?, 1, ?)', draft.draftId, owner, JSON.stringify(draft));
  return reply(previous ? 200 : 201, draft);
}

function getReview(id: string, draftId: string, revision: number) {
  const saved = row(offlineDb().getFirstSync<ReviewRow>('SELECT data, revision FROM reviews WHERE draft_id = ?', draftId));
  const review = JSON.parse(saved.data) as Review;
  if (saved.revision !== revision || review.reviewId !== id) throw new OfflineError(404);
  return review;
}

function saveReview(draftId: string, revision: number, review: Review) {
  offlineDb().runSync(`INSERT INTO reviews VALUES (?, ?, ?) ON CONFLICT(draft_id)
    DO UPDATE SET revision = excluded.revision, data = excluded.data`, draftId, revision, JSON.stringify(review));
}

function reviewWithWarnings(draft: Draft, review: Review, owner: string) {
  if (!review.publishable || !draft.areaId || !draft.custody || !draft.verificationQuestions.length ||
      photosFor(draft, owner).some(photo => !photo.ready)) return review;
  const warnings = questionWarnings(draft.verificationQuestions, {
    title: review.titlePreview, description: review.descriptionPreview, occurredAt: draft.occurredAt,
    areaId: draft.areaId, custody: draft.custody, photos: [], publicLocationLabel: review.publicLocationLabelPreview,
  });
  return { ...review, verificationQuestionWarnings: warnings };
}

function publish(draft: Draft, revision: number, { input, owner }: Context) {
  const published = offlineDb().getFirstSync<{ data: string }>('SELECT data FROM posts WHERE id = ? AND owner = ?', draft.draftId, owner);
  if (published) return reply(201, JSON.parse(published.data) as MyPost);
  const location = validatePostLocation(draft.type, draft.location, sampleCampusGeo);
  if (!location) throw new OfflineError(422, 'location', undefined, 'LOCATION_REQUIRED');
  const attached = photosFor(draft, owner);
  if (draft.type === 'found' && !attached.length) throw new OfflineError(422, 'photoUploadIds', undefined, 'PHOTO_REQUIRED');
  if (attached.some(photo => !photo.ready)) throw new OfflineError(422, 'photoUploadIds');
  if (draft.type === 'found' && !draft.verificationQuestions.length) throw new OfflineError(422, 'verificationQuestions');
  const review = draft.type === 'found' ? getReview(text(input.textReviewId, 'textReviewId', 100), draft.draftId, revision) : null;
  if (review && !review.publishable) throw new OfflineError(422, 'textReviewId', undefined, 'TEXT_REDACTION_REQUIRED');
  const post: MyPost = {
    postId: draft.draftId, type: draft.type, title: review?.titlePreview ?? draft.title,
    description: review?.descriptionPreview ?? draft.description, publicLocationLabel: review?.publicLocationLabelPreview ?? undefined,
    categoryId: draft.categoryId, areaId: location.areaId, occurredAt: draft.occurredAt, occurredUntil: draft.occurredUntil,
    custody: draft.custody, privateNote: draft.privateNote, status: 'open', visibility: 'visible', publishedAt: new Date().toISOString(),
    photos: attached.map(photo => ({ imageId: photo.id, url: photo.uri, altText: 'Ảnh đồ vật' })),
    newClaimCount: 0, newResponseCount: 0, acceptedInteractionId: null,
  };
  offlineDb().runSync('INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?, ?)',
    post.postId, owner, post.type, post.publishedAt, JSON.stringify(post), JSON.stringify(draft.verificationQuestions), JSON.stringify(location.location));
  return reply(201, post);
}

export function draftRoute([id, action, reviewId, detail]: string[], context: Context) {
  const { method, input, owner } = context;
  if (!id && method === 'POST') return writeDraft(input, owner);
  if (!id) throw new OfflineError(404);
  const saved = row(offlineDb().getFirstSync<DraftRow>('SELECT data, revision FROM drafts WHERE id = ? AND owner = ?', id, owner));
  const draft: Draft = JSON.parse(saved.data);
  if (!action && method === 'GET') return reply(200, draft);
  if (action === 'publications' && method === 'POST') return publish(draft, saved.revision, context);
  if (method !== 'GET' && offlineDb().getFirstSync('SELECT id FROM posts WHERE id = ?', id)) throw new OfflineError(409);
  if (!action && method === 'PATCH') return writeDraft(input, owner, saved);
  if (draft.type !== 'found') throw new OfflineError(404);
  if (action === 'verification-questions' && method === 'PUT') {
    draft.verificationQuestions = readQuestions(input);
    offlineDb().runSync('UPDATE drafts SET data = ?, revision = revision + 1 WHERE id = ?', JSON.stringify(draft), id);
    return reply(200, { questions: draft.verificationQuestions });
  }
  if (action === 'verification-question-suggestions' && method === 'POST') return suggestQuestions();
  if (action !== 'text-redaction-reviews') throw new OfflineError(404);
  if (!reviewId && method === 'POST') {
    if (input.title !== draft.title || input.description !== draft.description) throw new OfflineError(409);
    const titlePreview = maskText(draft.title), descriptionPreview = maskText(draft.description);
    const label = draft.publicLocationLabel ? maskText(draft.publicLocationLabel) : null;
    const valid = publishableText(titlePreview, descriptionPreview) && (!label || [...label].length <= 100);
    const review: Review = { reviewId: randomUUID(), titlePreview, descriptionPreview,
      publicLocationLabelPreview: label && [...label].length <= 100 ? label : null,
      mode: valid ? 'assisted' : 'manualRequired', publishable: valid, reviewedAt: new Date().toISOString() };
    saveReview(id, saved.revision, review);
    return reply(201, review);
  }
  const review = getReview(reviewId, id, saved.revision);
  if (!detail && method === 'GET') return reply(200, reviewWithWarnings(draft, review, owner));
  if (detail === 'original-text' && method === 'GET') return reply(200, {
    title: draft.title, description: draft.description, publicLocationLabel: draft.publicLocationLabel,
  });
  if (detail === 'manual-redaction' && method === 'PUT') {
    const titlePreview = text(input.titlePreview, 'titlePreview', 100);
    const descriptionPreview = text(input.descriptionPreview, 'descriptionPreview', 2000);
    const supplied = input.publicLocationLabelPreview === undefined ? review.publicLocationLabelPreview : input.publicLocationLabelPreview;
    const label = supplied == null ? null : text(supplied, 'publicLocationLabelPreview', 100, true).trim() || null;
    if (!publishableText(titlePreview, descriptionPreview) || (label && maskText(label) !== label)) throw new OfflineError(422, 'textReviewId');
    const next: Review = { ...review, reviewId: randomUUID(), titlePreview, descriptionPreview, publicLocationLabelPreview: label,
      mode: 'manual', publishable: true, reviewedAt: new Date().toISOString() };
    saveReview(id, saved.revision, next);
    return reply(200, next);
  }
  throw new OfflineError(404);
}
