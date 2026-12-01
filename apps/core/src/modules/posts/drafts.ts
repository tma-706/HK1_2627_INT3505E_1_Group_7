import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import type { IdentityService } from '../identity/service.js';
import { api, uuid } from '../profile/http.js';
import { sampleCampusGeo, validatePostLocation } from './campus-geo.js';
import { draftHandler, registerDraftErrors, type DraftContext } from './draft-http.js';
import { DraftError, bodyRecord, draftFields, maskText, publishableText, questionWarnings, requiredText,
  verificationTexts, type DraftFields, type Question } from './draft-policy.js';
import { postPhoto, privatePostPhoto, type PostStorage } from './post-photos.js';
import { verificationSuggestions, type QuestionProvider } from './verification-suggestions.js';

const drafts = `${api}/post-drafts`;
type Draft = DraftFields & { draft_id: string; updated_at: Date; revision: number; published_post_id: string | null };
type Review = {
  reviewId: string; titlePreview: string; descriptionPreview: string; mode: string; publishable: boolean; reviewedAt: Date;
};
const reviewColumns = `review_id AS "reviewId", title_preview AS "titlePreview",
  description_preview AS "descriptionPreview", mode, publishable, reviewed_at AS "reviewedAt"`;
type DraftParams = { draftId: string; reviewId?: string };

export async function ownDraft(context: DraftContext, id: string, write: boolean, requiredType?: Draft['type']): Promise<Draft> {
  if (!uuid.test(id)) throw new DraftError(404);
  const { rows: [draft] } = await context.client.query<Draft>(`
    SELECT * FROM public.post_drafts WHERE draft_id = $1 AND account_id = $2 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [id, context.accountId]);
  if (!draft || (requiredType && draft.type !== requiredType)) throw new DraftError(404);
  if (write && draft.published_post_id) throw new DraftError(409);
  return draft;
}

async function questions(client: PoolClient, draftId: string) {
  const { rows } = await client.query<Question>(`
    SELECT question_id AS "questionId", text FROM public.draft_verification_questions
    WHERE draft_id = $1 ORDER BY position`, [draftId]);
  return rows;
}

async function draftView(client: PoolClient, draft: Draft) {
  return {
    draftId: draft.draft_id, type: draft.type, title: draft.title, description: draft.description,
    categoryId: draft.category_id, occurredAt: draft.occurred_at, location: draft.location,
    ...(draft.area_id && { areaId: draft.area_id }), ...(draft.custody && { custody: draft.custody }),
    ...(draft.private_note !== null && { privateNote: draft.private_note }),
    photoUploadIds: draft.photo_ids, verificationQuestions: draft.type === 'found' ? await questions(client, draft.draft_id) : [],
    updatedAt: draft.updated_at,
  };
}

function values(draft: DraftFields) {
  return [draft.type, draft.title, draft.description, draft.category_id, draft.occurred_at,
    draft.custody, draft.private_note, draft.location, draft.area_id, draft.photo_ids];
}

async function photos(client: PoolClient, draft: Pick<Draft, 'draft_id' | 'photo_ids'>, lock = false) {
  const { rows } = await client.query<{ upload_id: string; rendition_key: string | null; status: string; public_clues: string[] | null }>(`
    SELECT upload_id, rendition_key, status, public_clues FROM public.draft_photo_uploads
    WHERE draft_id = $1 AND upload_id = ANY($2::text[]) ORDER BY upload_id ${lock ? 'FOR UPDATE' : ''}`,
    [draft.draft_id, draft.photo_ids]);
  return rows;
}

async function currentReview(client: PoolClient, draft: Draft, reviewId: string | undefined, stale = 409 as 409 | 404) {
  if (!reviewId || !uuid.test(reviewId)) throw new DraftError(404);
  const { rows: [review] } = await client.query<Review & { revision: number }>(`
    SELECT ${reviewColumns}, revision FROM public.draft_text_reviews
    WHERE draft_id = $1 AND review_id = $2`, [draft.draft_id, reviewId]);
  if (!review) throw new DraftError(404);
  if (review.revision !== draft.revision) throw new DraftError(stale);
  const { revision: _, ...view } = review;
  return view;
}

function warningList(draft: Draft, review: Review, saved: Question[], photoClues: string[]) {
  return questionWarnings(saved, { title: review.titlePreview, description: review.descriptionPreview,
    occurredAt: draft.occurred_at.toISOString(), areaId: draft.area_id ?? '', custody: draft.custody ?? '', photos: photoClues });
}

export async function registerPostDrafts(app: FastifyInstance, identity: IdentityService, origin: string,
  storage?: PostStorage, provider?: QuestionProvider) {
  registerDraftErrors(app);
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url;
    if ((request.method === 'GET' && route === drafts + '/:draftId') ||
        route === drafts + '/:draftId/verification-questions' ||
        route === drafts + '/:draftId/verification-question-suggestions') {
      request.log.info({ route, status: reply.statusCode, elapsedMs: reply.elapsedTime }, 'Verification operation completed');
    }
  });
  const add = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, handler: Parameters<typeof draftHandler>[2]) =>
    app.route({ method, url: drafts + path, bodyLimit: 24_576, handler: draftHandler(identity, method !== 'GET', handler) });
  const target = (request: FastifyRequest, context: DraftContext, write: boolean) =>
    ownDraft(context, (request.params as DraftParams).draftId, write);

  add('POST', '', async (request, context) => {
    const fields = draftFields(request.body);
    if (fields.photo_ids.length) throw new DraftError(422, 'photoUploadIds', 'PHOTOS_MUST_BELONG_TO_DRAFT');
    const id = randomUUID();
    const { rows: [draft] } = await context.client.query<Draft>(`
      INSERT INTO public.post_drafts (draft_id, account_id, type, title, description, category_id, occurred_at,
        custody, private_note, location, area_id, photo_ids)
      VALUES ($11, $12, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`, [...values(fields), id, context.accountId]);
    return { status: 201, location: `${drafts}/${id}`, body: await draftView(context.client, draft) };
  });

  add('GET', '/:draftId', async (request, context) =>
    ({ body: await draftView(context.client, await target(request, context, false)) }));

  add('PATCH', '/:draftId', async (request, context) => {
    const draft = await target(request, context, true);
    const fields = draftFields(request.body, draft);
    const attached = await photos(context.client, { ...fields, draft_id: draft.draft_id });
    if (attached.length !== fields.photo_ids.length) throw new DraftError(422, 'photoUploadIds', 'PHOTOS_MUST_BELONG_TO_DRAFT');
    const { rows: [updated] } = await context.client.query<Draft>(`
      UPDATE public.post_drafts SET type = $1, title = $2, description = $3, category_id = $4, occurred_at = $5,
        custody = $6, private_note = $7, location = $8, area_id = $9, photo_ids = $10,
        revision = revision + 1, updated_at = now()
      WHERE draft_id = $11 RETURNING *`, [...values(fields), draft.draft_id]);
    return { body: await draftView(context.client, updated) };
  });

  add('PUT', '/:draftId/verification-questions', async (request, context) => {
    const draft = await ownDraft(context, (request.params as DraftParams).draftId, true, 'found');
    const texts = verificationTexts(request.body);
    await context.client.query('DELETE FROM public.draft_verification_questions WHERE draft_id = $1', [draft.draft_id]);
    for (const [index, text] of texts.entries()) {
      await context.client.query(`INSERT INTO public.draft_verification_questions (draft_id, position, question_id, text)
        VALUES ($1, $2, $3, $4)`, [draft.draft_id, index + 1, randomUUID(), text]);
    }
    await context.client.query('UPDATE public.post_drafts SET revision = revision + 1, updated_at = now() WHERE draft_id = $1', [draft.draft_id]);
    // The question-only revision can reuse the exact redacted text, while warnings are derived from new IDs on GET.
    await context.client.query(`
      INSERT INTO public.draft_text_reviews
        (draft_id, revision, review_id, title_preview, description_preview, mode, publishable, reviewed_at)
      SELECT draft_id, revision + 1, $3, title_preview, description_preview, mode, publishable, reviewed_at
      FROM public.draft_text_reviews WHERE draft_id = $1 AND revision = $2`,
    [draft.draft_id, draft.revision, randomUUID()]);
    return { body: { questions: await questions(context.client, draft.draft_id) } };
  });

  app.post(drafts + '/:draftId/verification-question-suggestions',
    verificationSuggestions(identity, async (request, context) => {
      const draft = await ownDraft(context, (request.params as DraftParams).draftId, false, 'found');
      if (draft.published_post_id) throw new DraftError(409);
      const { rows: [review] } = await context.client.query<{ descriptionPreview: string }>(`
        SELECT description_preview AS "descriptionPreview"
        FROM public.draft_text_reviews WHERE draft_id = $1 AND revision = $2 AND publishable`,
      [draft.draft_id, draft.revision]);
      const attached = provider && review ? await photos(context.client, draft) : [];
      const renditionKeys = attached.flatMap(photo => photo.status === 'ready' && photo.rendition_key ? [photo.rendition_key] : []);
      return { revision: JSON.stringify([draft.revision, review?.descriptionPreview, renditionKeys]),
        input: review ? { description: review.descriptionPreview, renditionKeys } : null };
    }, provider, storage));

  add('POST', '/:draftId/text-redaction-reviews', async (request, context) => {
    const draft = await target(request, context, true);
    const input = bodyRecord(request.body, ['title', 'description']);
    const title = requiredText(input.title, 'title', 5, 100);
    const description = requiredText(input.description, 'description', 20, 2000);
    if (title !== draft.title || description !== draft.description) throw new DraftError(409);
    const titlePreview = maskText(title), descriptionPreview = maskText(description);
    const valid = publishableText(titlePreview, descriptionPreview);
    const { rows: [review] } = await context.client.query<Review>(`
      INSERT INTO public.draft_text_reviews
        (draft_id, revision, review_id, title_preview, description_preview, mode, publishable)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (draft_id, revision) DO UPDATE SET reviewed_at = public.draft_text_reviews.reviewed_at
      RETURNING ${reviewColumns}`,
      [draft.draft_id, draft.revision, randomUUID(), titlePreview, descriptionPreview, valid ? 'assisted' : 'manualRequired', valid]);
    return { status: 201, location: `${drafts}/${draft.draft_id}/text-redaction-reviews/${review.reviewId}`, body: review };
  });

  const reviewPath = '/:draftId/text-redaction-reviews/:reviewId';
  const reviewFor = (request: FastifyRequest, context: DraftContext, draft: Draft) =>
    currentReview(context.client, draft, (request.params as DraftParams).reviewId, request.method === 'GET' ? 404 : 409);
  add('GET', reviewPath, async (request, context) => {
    const draft = await target(request, context, false);
    const review = await reviewFor(request, context, draft);
    if (!review.publishable || !draft.area_id || draft.type !== 'found') return { body: review };
    const saved = await questions(context.client, draft.draft_id);
    const attached = await photos(context.client, draft);
    if (!saved.length || attached.length !== draft.photo_ids.length ||
        attached.some(photo => photo.status !== 'ready' || photo.public_clues === null)) {
      return { body: review };
    }
    return { body: { ...review, verificationQuestionWarnings: warningList(draft, review, saved,
      attached.flatMap(photo => photo.public_clues ?? [])) } };
  });

  add('GET', reviewPath + '/original-text', async (request, context) => {
    const draft = await target(request, context, false);
    await reviewFor(request, context, draft);
    return { body: { title: draft.title, description: draft.description } };
  });

  add('PUT', reviewPath + '/manual-redaction', async (request, context) => {
    const draft = await target(request, context, true);
    const review = await reviewFor(request, context, draft);
    const body = bodyRecord(request.body, ['titlePreview', 'descriptionPreview']);
    const title = requiredText(body.titlePreview, 'titlePreview', 1, 100);
    const description = requiredText(body.descriptionPreview, 'descriptionPreview', 1, 2000);
    if (!publishableText(title, description)) throw new DraftError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
    const { rows: [updated] } = await context.client.query<Review>(`
      UPDATE public.draft_text_reviews
      SET review_id = $2, title_preview = $3, description_preview = $4, mode = 'manual', publishable = true,
        reviewed_at = now(), warning_count = NULL
      WHERE review_id = $1 RETURNING ${reviewColumns}`, [review.reviewId, randomUUID(), title, description]);
    return { body: updated };
  });

  add('POST', '/:draftId/publications', async (request, context) => {
    const draft = await target(request, context, true);
    const input = bodyRecord(request.body, ['textReviewId']);
    const { client } = context;
    const isFound = draft.type === 'found';
    const location = validatePostLocation(draft.type, draft.location, sampleCampusGeo);
    if (!location) throw new DraftError(422, 'location', 'LOCATION_REQUIRED');
    const saved = isFound ? await questions(client, draft.draft_id) : [];
    if (isFound && (!saved.length || saved.length > 3)) {
      throw new DraftError(422, 'verificationQuestions', 'INVALID_VERIFICATION_QUESTIONS');
    }
    if (isFound && input.textReviewId === undefined) {
      throw new DraftError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
    }
    const review = input.textReviewId === undefined ? undefined : await currentReview(
      client, draft, requiredText(input.textReviewId, 'textReviewId', 1, 128), isFound ? 409 : 404,
    ).catch((error: unknown) => {
      if (error instanceof DraftError && error.status === 404) throw new DraftError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
      throw error;
    });
    if (isFound && (!review || !review.publishable || !publishableText(review.titlePreview, review.descriptionPreview))) {
      throw new DraftError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
    }
    const attached = await photos(client, draft, true);
    const byId = new Map(attached.map(photo => [photo.upload_id, photo]));
    const renditions = draft.photo_ids.map(imageId => {
      const photo = byId.get(imageId);
      if (photo?.status !== 'ready' || !photo.rendition_key || (isFound && photo.public_clues === null)) {
        throw new DraftError(422, 'photoUploadIds', 'PHOTOS_NOT_READY');
      }
      return { imageId, key: photo.rendition_key };
    });
    if (attached.length !== draft.photo_ids.length) {
      throw new DraftError(422, 'photoUploadIds', 'PHOTOS_NOT_READY');
    }
    const title = isFound && review ? review.titlePreview : draft.title;
    const description = isFound && review ? review.descriptionPreview : draft.description;
    const postId = randomUUID();
    const locationPath = `${api}/me/posts/${postId}`;
    const responsePhotos = await Promise.all(renditions.map(photo => isFound
      ? postPhoto(origin, postId, photo.imageId)
      : privatePostPhoto(storage, photo.imageId, photo.key, context.expiresAt)));
    const now = new Date();
    if (context.expiresAt <= now) throw new DraftError(401);
    const point = location.location.kind === 'point' ? location.location.point : location.location.center;
    const radius = location.location.kind === 'circle' ? location.location.radiusM : null;
    if (isFound && review) {
      const warnings = warningList(draft, review, saved, attached.flatMap(photo => photo.public_clues ?? []));
      await client.query('UPDATE public.draft_text_reviews SET warning_count = $2 WHERE review_id = $1',
        [review.reviewId, warnings.length]);
    }
    await client.query(`INSERT INTO public.posts
      (post_id, type, title, description, category_id, area_id, occurred_at, published_at, status, visibility,
       author_display_name, share_url, custody, author_account_id, private_note)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', 'visible',
      COALESCE((SELECT display_name FROM public.personal_profiles WHERE account_id = $9), 'Thành viên'), $10, $11, $9, $12)`,
      [postId, draft.type, title, description, draft.category_id, location.areaId,
        draft.occurred_at, now, context.accountId, origin + (isFound ? `${api}/posts/${postId}` : locationPath),
        draft.custody, draft.private_note]);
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
    return { status: 201, location: locationPath, body: {
      postId, type: draft.type, title, description,
      categoryId: draft.category_id, areaId: location.areaId, occurredAt: draft.occurred_at,
      publishedAt: now, status: 'open', visibility: 'visible', newClaimCount: 0, newResponseCount: 0,
      acceptedInteractionId: null, photos: responsePhotos,
      ...(draft.custody && { custody: draft.custody }),
      ...(draft.private_note !== null && { privateNote: draft.private_note }),
    } };
  });
}
