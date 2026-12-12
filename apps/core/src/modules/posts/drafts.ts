import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import type { IdentityService } from '../identity/service.js';
import { api } from '../profile/http.js';
import { draftHandler, registerDraftErrors, type DraftContext } from './draft-http.js';
import { DraftError, bodyRecord, draftFields, maskText, publishableText, requiredText,
  verificationTexts, type DraftFields } from './draft-policy.js';
import { draftQuestionWarnings } from './draft-question-warnings.js';
import { currentDraftReview, draftPhotos, draftQuestions, ownDraft, reviewColumns, type Draft, type Review } from './draft-store.js';
import type { PostStorage } from './post-photos.js';
import { publishPost } from './publish-post.js';
import { verificationSuggestions, type QuestionProvider } from './verification-suggestions.js';

const drafts = `${api}/post-drafts`;
type DraftParams = { draftId: string; reviewId?: string };

async function draftView(client: PoolClient, draft: Draft) {
  return {
    draftId: draft.draft_id, type: draft.type, title: draft.title, description: draft.description,
    categoryId: draft.category_id, documentDetails: draft.document_details ?? {}, occurredAt: draft.occurred_at, location: draft.location,
    ...(draft.occurred_until && { occurredUntil: draft.occurred_until }),
    ...(draft.area_id && { areaId: draft.area_id }), ...(draft.custody && { custody: draft.custody }),
    ...(draft.private_note !== null && { privateNote: draft.private_note }),
    ...(draft.public_location_label && { publicLocationLabel: draft.public_location_label }),
    photoUploadIds: draft.photo_ids, verificationQuestions: draft.type === 'found' ? await draftQuestions(client, draft.draft_id) : [],
    updatedAt: draft.updated_at,
  };
}

function values(draft: DraftFields) {
  return [draft.type, draft.title, draft.description, draft.category_id, draft.occurred_at,
    draft.custody, draft.private_note, draft.location, draft.area_id, draft.photo_ids, draft.occurred_until];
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
        custody, private_note, location, area_id, photo_ids, occurred_until, public_location_label, document_details)
      VALUES ($12, $13, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $14, $15) RETURNING *`, [...values(fields), id, context.accountId, fields.public_location_label, JSON.stringify(fields.document_details ?? {})]);
    return { status: 201, location: `${drafts}/${id}`, body: await draftView(context.client, draft) };
  });

  add('GET', '/:draftId', async (request, context) =>
    ({ body: await draftView(context.client, await target(request, context, false)) }));

  add('PATCH', '/:draftId', async (request, context) => {
    const draft = await target(request, context, true);
    const fields = draftFields(request.body, draft);
    const attached = await draftPhotos(context.client, { ...fields, draft_id: draft.draft_id });
    if (attached.length !== fields.photo_ids.length) throw new DraftError(422, 'photoUploadIds', 'PHOTOS_MUST_BELONG_TO_DRAFT');
    const { rows: [updated] } = await context.client.query<Draft>(`
      UPDATE public.post_drafts SET type = $1, title = $2, description = $3, category_id = $4, occurred_at = $5,
        custody = $6, private_note = $7, location = $8, area_id = $9, photo_ids = $10, occurred_until = $11,
        public_location_label = $13, document_details = $14, revision = revision + 1, updated_at = now()
      WHERE draft_id = $12 RETURNING *`, [...values(fields), draft.draft_id, fields.public_location_label, JSON.stringify(fields.document_details ?? {})]);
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
        (draft_id, revision, review_id, title_preview, description_preview, mode, publishable, reviewed_at, public_location_label_preview)
      SELECT draft_id, revision + 1, $3, title_preview, description_preview, mode, publishable, reviewed_at, public_location_label_preview
      FROM public.draft_text_reviews WHERE draft_id = $1 AND revision = $2`,
    [draft.draft_id, draft.revision, randomUUID()]);
    return { body: { questions: await draftQuestions(context.client, draft.draft_id) } };
  });

  app.post(drafts + '/:draftId/verification-question-suggestions',
    verificationSuggestions(identity, async (request, context) => {
      const draft = await ownDraft(context, (request.params as DraftParams).draftId, false, 'found');
      if (draft.published_post_id) throw new DraftError(409);
      const { rows: [review] } = await context.client.query<{ descriptionPreview: string }>(`
        SELECT description_preview AS "descriptionPreview"
        FROM public.draft_text_reviews WHERE draft_id = $1 AND revision = $2 AND publishable`,
      [draft.draft_id, draft.revision]);
      const attached = provider && review ? await draftPhotos(context.client, draft) : [];
      const renditionKeys = attached.flatMap(photo => photo.status === 'ready' && photo.rendition_key ? [photo.rendition_key] : []);
      return { revision: JSON.stringify([draft.revision, review?.descriptionPreview, renditionKeys]),
        input: review ? { description: review.descriptionPreview, renditionKeys } : null };
    }, provider, storage));

  add('POST', '/:draftId/text-redaction-reviews', async (request, context) => {
    const draft = await target(request, context, true);
    const input = bodyRecord(request.body, ['title', 'description']);
    const title = requiredText(input.title, 'title', 1, 100);
    const description = requiredText(input.description, 'description', 1, 2000);
    if (title !== draft.title || description !== draft.description) throw new DraftError(409);
    const titlePreview = maskText(title), descriptionPreview = maskText(description);
    const maskedLabel = draft.public_location_label ? maskText(draft.public_location_label) : null;
    const labelPreview = maskedLabel && [...maskedLabel].length <= 100 ? maskedLabel : null;
    const valid = publishableText(titlePreview, descriptionPreview) && (!maskedLabel || labelPreview !== null);
    const { rows: [review] } = await context.client.query<Review>(`
      INSERT INTO public.draft_text_reviews
        (draft_id, revision, review_id, title_preview, description_preview, mode, publishable, public_location_label_preview)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (draft_id, revision) DO UPDATE SET reviewed_at = public.draft_text_reviews.reviewed_at
      RETURNING ${reviewColumns}`,
      [draft.draft_id, draft.revision, randomUUID(), titlePreview, descriptionPreview, valid ? 'assisted' : 'manualRequired', valid, labelPreview]);
    return { status: 201, location: `${drafts}/${draft.draft_id}/text-redaction-reviews/${review.reviewId}`, body: review };
  });

  const reviewPath = '/:draftId/text-redaction-reviews/:reviewId';
  const reviewFor = (request: FastifyRequest, context: DraftContext, draft: Draft) =>
    currentDraftReview(context.client, draft, (request.params as DraftParams).reviewId, request.method === 'GET' ? 404 : 409);
  add('GET', reviewPath, async (request, context) => {
    const draft = await target(request, context, false);
    const review = await reviewFor(request, context, draft);
    if (!review.publishable || !draft.area_id || draft.type !== 'found') return { body: review };
    const saved = await draftQuestions(context.client, draft.draft_id);
    const attached = await draftPhotos(context.client, draft);
    if (!saved.length || attached.length !== draft.photo_ids.length ||
        attached.some(photo => photo.status !== 'ready' || photo.public_clues === null)) {
      return { body: review };
    }
    return { body: { ...review, verificationQuestionWarnings: draftQuestionWarnings(draft, review, saved,
      attached.flatMap(photo => photo.public_clues ?? [])) } };
  });

  add('GET', reviewPath + '/original-text', async (request, context) => {
    const draft = await target(request, context, false);
    await reviewFor(request, context, draft);
    return { body: { title: draft.title, description: draft.description, ...(draft.public_location_label && { publicLocationLabel: draft.public_location_label }) } };
  });

  add('PUT', reviewPath + '/manual-redaction', async (request, context) => {
    const draft = await target(request, context, true);
    const review = await reviewFor(request, context, draft);
    const body = bodyRecord(request.body, ['titlePreview', 'descriptionPreview', 'publicLocationLabelPreview']);
    const title = requiredText(body.titlePreview, 'titlePreview', 1, 100);
    const description = requiredText(body.descriptionPreview, 'descriptionPreview', 1, 2000);
    const label = body.publicLocationLabelPreview === undefined ? review.publicLocationLabelPreview : body.publicLocationLabelPreview;
    if (label !== null && (typeof label !== 'string' || [...label].length > 100 || label.includes('\0') || maskText(label) !== label)) throw new DraftError(422, 'publicLocationLabelPreview', 'TEXT_REDACTION_REQUIRED');
    if (!publishableText(title, description)) throw new DraftError(422, 'textReviewId', 'TEXT_REDACTION_REQUIRED');
    const { rows: [updated] } = await context.client.query<Review>(`
      UPDATE public.draft_text_reviews
      SET review_id = $2, title_preview = $3, description_preview = $4, public_location_label_preview = $5, mode = 'manual', publishable = true,
        reviewed_at = now(), warning_count = NULL
      WHERE review_id = $1 RETURNING ${reviewColumns}`, [review.reviewId, randomUUID(), title, description, label?.trim() || null]);
    return { body: updated };
  });

  add('POST', '/:draftId/publications', async (request, context) => {
    const { draftId } = request.params as DraftParams;
    const body = await publishPost(context, draftId, request.body, origin, storage);
    return { status: 201, location: `${api}/me/posts/${body.postId}`, body };
  });
}
