import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import { xuanThuyDemoSearchPoints } from '@lost-found/post-rules/geo';
import { draftHandler, registerDraftErrors, withPostSession } from '../apps/core/dist/modules/posts/draft-http.js';
import { createDraftImageWorker } from '../apps/core/dist/modules/posts/draft-image-worker.js';
import { registerPosts } from '../apps/core/dist/modules/posts/feed.js';
import { draftPhotoHandlers, registerDraftUploads } from '../apps/core/dist/modules/posts/draft-images.js';
import { bodyRecord, draftFields, requiredText, verificationTexts } from '../apps/core/dist/modules/posts/draft-policy.js';
import { draftQuestionWarnings } from '../apps/core/dist/modules/posts/draft-question-warnings.js';
import { currentDraftReview, draftPhotos, ownDraft } from '../apps/core/dist/modules/posts/draft-store.js';
import { registerPostDrafts } from '../apps/core/dist/modules/posts/drafts.js';
import { registerVerificationRoutes } from '../apps/core/dist/modules/posts/verification-routes.js';
import { registerMyPosts } from '../apps/core/dist/modules/posts/my-posts.js';
import { readOwnerPhotos, readPublicPhotos, registerPublicPostPhotos } from '../apps/core/dist/modules/posts/post-photos.js';
import { matchingPublicSearchAreas } from '../apps/core/dist/modules/posts/public-search-areas.js';
import { publishPost } from '../apps/core/dist/modules/posts/publish-post.js';
import { readPublishedPostLocation } from '../apps/core/dist/modules/posts/published-post-location.js';
import {
  foundPost, replacePublishedQuestions, requireEditableQuestions,
} from '../apps/core/dist/modules/posts/published-questions.js';
import { scriptedDb } from './support/scripted-db.mjs';

const draftId = '10000000-1000-4000-8000-100000000000';
const reviewId = '20000000-2000-4000-8000-200000000000';
const imageId = 'post-30000000-3000-4000-8000-300000000000';
const accountId = 'member-1';
const origin = 'https://example.test';
const at = new Date('2026-12-04T03:00:00Z');
const expiresAt = new Date('2099-01-01T00:00:00Z');
const token = 'a'.repeat(43);
const context = client => ({ client, accountId, at, expiresAt });
const identity = client => ({ async withSession(value, _write, action) {
  assert.equal(value, token);
  return { status: 'allowed', value: await action(client, { account_id: accountId }, { expires_at: expiresAt }, at) };
} });

const point = xuanThuyDemoSearchPoints.library;
const found = {
  draft_id: draftId, type: 'found', revision: 2, published_post_id: null,
  title: 'Ví da', description: 'Một chiếc ví được tìm thấy gần thư viện.',
  category_id: 'uncategorized', area_id: 'vnu-xuan-thuy', occurred_at: at, occurred_until: null,
  custody: 'heldByFinder', location: { kind: 'point', point }, photo_ids: [imageId], private_note: 'Dấu riêng',
};
const review = { revision: 2, reviewId, titlePreview: 'Ví da', descriptionPreview: 'Ví được nhặt gần thư viện.',
  publicLocationLabelPreview: null, publishable: true };
const questions = [{ questionId: 'q1', text: 'Mặt sau có dấu gì?' }];
const own = { sql: /FROM public.post_drafts .*account_id = \$2 FOR UPDATE/, rows: [found],
  check: args => assert.deepEqual(args, [draftId, accountId]) };
const getReview = { sql: /FROM public.draft_text_reviews/, rows: [review] };
const getQuestions = { sql: /FROM public.draft_verification_questions/, rows: questions };
const readyPhoto = { upload_id: imageId, status: 'ready', rendition_key: 'renditions/ready.webp', public_clues: [] };
const getPhotos = { sql: /FROM public.draft_photo_uploads .*FOR UPDATE/, rows: [readyPhoto] };

test('bodyRecord rejects malformed bodies and fields outside the write contract', () => {
  assert.deepEqual(bodyRecord({ title: 'Ví da' }, ['title']), { title: 'Ví da' });
  for (const body of [null, [], 'title', { title: 'Ví da', status: 'visible' }]) {
    assert.throws(() => bodyRecord(body, ['title']), { status: 400 });
  }
});

test('requiredText preserves valid input and rejects text outside the allowed length', () => {
  assert.equal(requiredText('Ví', 'title', 1, 2), 'Ví');
  for (const value of ['', '  ', 'Ví da', 43]) {
    assert.throws(() => requiredText(value, 'title', 1, 2), { status: 400, field: 'title', code: 'INVALID_LENGTH' });
  }
});

test('verificationTexts accepts one to three questions and rejects bad counts and lengths', () => {
  const valid = ['A?', 'B?', 'C?'];
  assert.deepEqual(verificationTexts({ questions: valid }), valid);
  for (const questions of [[], [...valid, 'D?'], 'A?']) {
    assert.throws(() => verificationTexts({ questions }), { status: 400, code: 'INVALID_COUNT' });
  }
  assert.throws(() => verificationTexts({ questions: ['x'.repeat(201)] }), { status: 400, code: 'INVALID_LENGTH' });
});

test('ownDraft checks ownership, expected type and publication status before allowing writes', async () => {
  await assert.rejects(ownDraft(context(scriptedDb()), 'invalid-id', true), { status: 404 });
  for (const [rows, type, status] of [[[], 'found', 404], [[found], 'lost', 404],
    [[{ ...found, published_post_id: 'already-published' }], 'found', 409]]) {
    const db = scriptedDb({ ...own, rows });
    await assert.rejects(ownDraft(context(db), draftId, true, type), { status });
    db.assertDone();
  }
});

test('currentDraftReview rejects missing and stale revisions and omits the internal revision from the view', async () => {
  const missing = scriptedDb({ ...getReview, rows: [] });
  await assert.rejects(currentDraftReview(missing, found, reviewId), { status: 404 });
  missing.assertDone();
  const db = scriptedDb(getReview, getReview);
  await assert.rejects(currentDraftReview(db, { ...found, revision: 3 }, reviewId), { status: 409 });
  const { revision: _, ...expected } = review;
  assert.deepEqual(await currentDraftReview(db, found, reviewId), expected);
  db.assertDone();
});

test('draftPhotos selects only attached IDs for the owning draft under a write lock', async () => {
  const db = scriptedDb({ ...getPhotos, check: args => assert.deepEqual(args, [draftId, [imageId]]) });
  assert.deepEqual(await draftPhotos(db, found, true), [readyPhoto]);
  db.assertDone();
});

test('draftQuestionWarnings uses the public location label and processed image clues', () => {
  const saved = [{ questionId: 'color', text: 'Ví có màu gì?' }];
  const warnings = draftQuestionWarnings(found, { ...review, publicLocationLabelPreview: 'Thư viện' }, saved, ['xanh']);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].questionId, 'color');
  assert.equal(warnings[0].code, 'VERIFICATION_QUESTION_TOO_EASY');
  assert.deepEqual(draftQuestionWarnings(found, review, saved, []), []);
});

test('publishPost blocks invalid location, missing questions and pending images before writing a post', async () => {
  for (const [steps, code] of [
    [[{ ...own, rows: [{ ...found, location: null }] }], 'LOCATION_REQUIRED'],
    [[own, { ...getQuestions, rows: [] }], 'INVALID_VERIFICATION_QUESTIONS'],
    [[own, getQuestions, getReview, { ...getPhotos, rows: [{ ...readyPhoto, status: 'processing' }] }], 'PHOTOS_NOT_READY'],
  ]) {
    const db = scriptedDb(...steps);
    await assert.rejects(publishPost(context(db), draftId, { textReviewId: reviewId }, origin), { status: 422, code });
    db.assertDone();
  }
});

test('publishPost publishes the reviewed text, ordered photo and outbox event before closing the draft', async () => {
  let postId;
  const db = scriptedDb(own, getQuestions, getReview, getPhotos,
    { sql: /UPDATE public.draft_text_reviews SET warning_count/, check: args => assert.deepEqual(args, [reviewId, 0]) },
    { sql: /INSERT INTO public.posts /, check: args => {
      postId = args[0];
      assert.match(postId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(args.slice(1, 4), ['found', review.titlePreview, review.descriptionPreview]);
    } },
    { sql: /INSERT INTO public.published_post_locations/,
      check: args => assert.deepEqual(args.slice(0, 5), [postId, 'found', point.latitude, point.longitude, null]) },
    { sql: /INSERT INTO public.published_verification_questions/, check: args => assert.deepEqual(args, [draftId, postId]) },
    { sql: /INSERT INTO public.published_post_photos/,
      check: args => assert.deepEqual(args, [postId, imageId, 1, readyPhoto.rendition_key]) },
    { sql: /INSERT INTO public.post_match_outbox/,
      check: args => assert.deepEqual(args.slice(1), [postId, found.revision]) },
    { sql: /UPDATE public.post_drafts SET published_post_id/,
      check: args => assert.deepEqual(args.slice(0, 2), [draftId, postId]) },
  );
  const result = await publishPost(context(db), draftId, { textReviewId: reviewId }, origin);
  assert.equal(result.postId, postId);
  assert.equal(result.description, review.descriptionPreview);
  assert.deepEqual(result.photos, [{ imageId, url: `${origin}/api/v1/posts/${postId}/photos/${imageId}` }]);
  db.assertDone();
});

test('foundPost uses the author or public-claimant scope, with the requested lock', async () => {
  const row = { status: 'open' };
  const client = scriptedDb(
    { sql: /author_account_id = \$2 FOR UPDATE/, rows: [row] },
    { sql: /author_account_id <> \$2 AND visibility = 'visible' FOR SHARE/ },
  );
  assert.equal(await foundPost(context(client), 'post', 'author', 'write'), row);
  await assert.rejects(foundPost(context(client), 'post', 'claimant', 'share'), { status: 404 });
  client.assertDone();
});

test('requireEditableQuestions locks after a claim or unresolved history', () => {
  assert.doesNotThrow(() => requireEditableQuestions({ first_claim_at: null, verification_history_unresolved: false }));
  assert.throws(() => requireEditableQuestions({ first_claim_at: at }), { status: 409, code: 'VERIFICATION_QUESTIONS_LOCKED' });
  assert.throws(() => requireEditableQuestions({ verification_history_unresolved: true }), { status: 409 });
});

test('replacePublishedQuestions skips a no-op and preserves IDs when questions are reordered', async () => {
  const old = [...questions, { questionId: 'q2', text: 'Phía trong có gì?' }];
  const select = { sql: /FROM public.published_verification_questions/, rows: old };
  const unchanged = scriptedDb(select);
  assert.deepEqual(await replacePublishedQuestions(unchanged, 'post', old.map(q => q.text)), old);
  unchanged.assertDone();
  const reversed = [...old].reverse();
  const changed = scriptedDb(select, { sql: /DELETE FROM public.published_verification_questions/ },
    ...reversed.map((q, index) => ({ sql: /INSERT INTO public.published_verification_questions/,
      check: args => assert.deepEqual(args, ['post', index + 1, q.questionId, q.text]) })),
    { sql: /SET verification_revision = verification_revision \+ 1/ });
  assert.deepEqual(await replacePublishedQuestions(changed, 'post', reversed.map(q => q.text)), reversed);
  changed.assertDone();
});

test('matchingPublicSearchAreas includes the exact public center and omits distant areas', () => {
  assert.deepEqual(matchingPublicSearchAreas({ center: point, radiusM: 0 }), ['xuan-thuy-library']);
  assert.deepEqual(matchingPublicSearchAreas({ center: xuanThuyDemoSearchPoints.sports, radiusM: 5 }), ['xuan-thuy-sports']);
  assert.deepEqual(matchingPublicSearchAreas({ center: { latitude: 0, longitude: 0 }, radiusM: 100 }), []);
});

test('readPublishedPostLocation reads owner-scoped point, circle and legacy null projections', async () => {
  for (const [rows, expected] of [
    [[], undefined],
    [[{ latitude: null, longitude: null, radius_m: null }], { location: null }],
    [[{ ...point, radius_m: null }], { location: { kind: 'point', point } }],
    [[{ ...point, radius_m: 25 }], { location: { kind: 'circle', center: point, radiusM: 25 } }],
  ]) {
    const db = scriptedDb({ sql: /WHERE post.post_id = \$1 AND post.author_account_id = \$2/, rows,
      check: args => assert.deepEqual(args, ['post', accountId]) });
    assert.deepEqual(await readPublishedPostLocation(db, accountId, 'post'), expected);
    db.assertDone();
  }
});

test('Owner photos retain ordering and sign Lost and non-public Found renditions', async () => {
  const postIds = ['found', 'returned-found', 'lost'];
  const db = scriptedDb(
    { sql: /FROM public.public_post_renditions.*ORDER BY post_id, position/,
      rows: [{ post_id: 'found', image_id: 'a b' }, { post_id: 'found', image_id: 'c' }] },
    { sql: /FROM public.published_post_photos.*LEFT JOIN public.public_post_renditions.*WHERE post.author_account_id = \$1 AND photo.post_id = ANY.*ORDER BY photo.post_id, photo.position/,
      check: args => assert.deepEqual(args, [accountId, postIds]),
      rows: [
        { post_id: 'found', image_id: 'a b', is_public: true },
        { post_id: 'found', image_id: 'c', is_public: true },
        { post_id: 'lost', image_id: 'private', rendition_key: 'lost.webp', is_public: false },
        { post_id: 'returned-found', image_id: 'second', rendition_key: 'returned-second.webp', is_public: false },
        { post_id: 'returned-found', image_id: 'first', rendition_key: 'returned-first.webp', is_public: false },
      ] });
  const publicPhotos = await readPublicPhotos(db, postIds, origin);
  assert.deepEqual(publicPhotos.get('found').map(photo => photo.url),
    [origin + '/api/v1/posts/found/photos/a%20b', origin + '/api/v1/posts/found/photos/c']);
  assert.equal(publicPhotos.has('returned-found'), false);
  const owner = await readOwnerPhotos(db, postIds, accountId, expiresAt, origin, {
    signPostPreview: async (key, type, expires) => {
      assert.equal(type, 'image/webp');
      assert.equal(expires, expiresAt);
      return origin + '/_media/preview?token=' + key;
    },
  });
  assert.deepEqual(owner.get('found'), publicPhotos.get('found'));
  assert.deepEqual(owner.get('lost'), [{ imageId: 'private', url: origin + '/_media/preview?token=lost.webp' }]);
  assert.deepEqual(owner.get('returned-found'), [
    { imageId: 'second', url: origin + '/_media/preview?token=returned-second.webp' },
    { imageId: 'first', url: origin + '/_media/preview?token=returned-first.webp' },
  ]);
  db.assertDone();
});

test('withPostSession passes the verified context and rejects forbidden sessions before calling the operation', async () => {
  const request = { headers: { authorization: 'Bearer ' + token } };
  const client = scriptedDb();
  const returned = await withPostSession(identity(client), request, false, async (receivedRequest, scope) => {
    assert.equal(receivedRequest, request);
    assert.deepEqual(scope, context(client));
    return 'result';
  });
  assert.equal(returned, 'result');
  await assert.rejects(withPostSession({ withSession: async () => ({ status: 'forbidden' }) }, request, true, () => {
    assert.fail('Forbidden session must not run the operation');
  }), { status: 403 });
});

test('draft photo status is owner-scoped and expires a pending upload without signing a preview', async t => {
  const db = scriptedDb({ sql: /FROM public.draft_photo_uploads .*d.account_id = \$2 FOR SHARE/,
    rows: [{ upload_id: imageId, status: 'pendingUpload', confirmation_expires_at: at, failure_code: null }],
    check: args => assert.deepEqual(args, [imageId, accountId]) });
  const storage = { signPostPreview: () => assert.fail('Pending photo has no preview') };
  const app = Fastify();
  t.after(() => app.close());
  app.get('/uploads/:uploadId', draftPhotoHandlers(identity(db), storage).status);
  const response = await app.inject({ url: '/uploads/' + imageId, headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, 'expired');
  assert.equal(response.json().previewUrl, null);
  db.assertDone();
});

test('My Posts pagination rejects invalid limits, preserves owner projection and binds the cursor to post type', async t => {
  const row = { postId: 'first', type: 'found', publishedAt: at, occurredAt: at, custody: 'heldByFinder',
    privateNote: 'private', pendingCount: 2 };
  const second = { ...row, postId: 'second' };
  const db = scriptedDb(
    { sql: /FROM public.posts WHERE author_account_id/, rows: [row, second] },
    { sql: /FROM public.published_post_photos/ },
    { sql: /FROM public.posts WHERE author_account_id/, rows: [] },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerMyPosts(app, identity(db), 'test-secret', origin);
  const get = url => app.inject({ url, headers: { authorization: 'Bearer ' + token } });
  assert.equal((await get('/api/v1/me/posts?type=found&limit=51')).statusCode, 400);
  const first = await get('/api/v1/me/posts?type=found&limit=1');
  assert.equal(first.statusCode, 200, first.body);
  const page = first.json();
  assert.equal(page.items[0].newClaimCount, 2);
  assert.equal(page.items[0].newResponseCount, 0);
  assert.equal(page.items[0].privateNote, 'private');
  assert.ok(page.nextCursor);
  const cursor = encodeURIComponent(page.nextCursor);
  assert.equal((await get('/api/v1/me/posts?type=lost&limit=1&cursor=' + cursor)).statusCode, 400);
  const next = await get('/api/v1/me/posts?type=found&limit=1&cursor=' + cursor);
  assert.equal(next.statusCode, 200, next.body);
  assert.deepEqual(next.json(), { items: [], nextCursor: null });
  db.assertDone();
});

test('public feed filters by a campus circle and binds the cursor to those filters', async t => {
  const first = { postId: 'first', publishedAt: at, occurredAt: at, type: 'found', title: 'Ví da' };
  const next = { ...first, postId: 'second' };
  const prefix = '/api/v1/posts?type=found&limit=1';
  const center = '&searchLat=' + point.latitude + '&searchLng=' + point.longitude;
  const filters = center + '&searchRadiusM=1';
  const rows = { sql: /FROM public.posts .*public.published_post_search_areas/, rows: [first, next],
    check: args => assert.deepEqual(args.slice(8), [2, ['xuan-thuy-library']]) };
  const db = scriptedDb(rows, { sql: /FROM public.public_post_renditions/ },
    { ...rows, rows: [], check: args => assert.deepEqual(args.slice(6, 8), [at.toISOString(), 'first']) },
    { ...rows, error: new Error('Synthetic database failure') });
  const app = Fastify();
  t.after(() => app.close());
  registerPosts(app, db, 'fixture-cursor-secret', origin);
  const get = url => app.inject({ url });
  for (const suffix of ['&limit=51', '&searchRadiusM=5', '&searchLat=0&searchLng=0&searchRadiusM=5',
    '&from=2026-12-04T00:00:00Z&to=2026-12-04T00:00:00Z', '&cursor=bad']) {
    assert.equal((await get(prefix + suffix)).statusCode, 400, suffix);
  }
  assert.equal((await get(prefix + center + '&searchRadiusM=51')).statusCode, 400);
  const page = await get(prefix + filters);
  assert.equal(page.statusCode, 200, page.body);
  assert.deepEqual(page.json().items.map(item => item.postId), ['first']);
  const cursor = encodeURIComponent(page.json().nextCursor);
  assert.equal((await get(prefix + '&cursor=' + cursor)).statusCode, 400);
  const page2 = await get(prefix + filters + '&cursor=' + cursor);
  assert.deepEqual(page2.json(), { items: [], nextCursor: null });
  assert.equal((await get(prefix + filters)).statusCode, 503);
  db.assertDone();
});

test('published draft writes reject missing location, review, photo and unusable reviewed text', async () => {
  for (const [steps, body, code] of [
    [[{ ...own, rows: [{ ...found, location: null }] }], {}, 'LOCATION_REQUIRED'],
    [[own, getQuestions], {}, 'TEXT_REDACTION_REQUIRED'],
    [[{ ...own, rows: [{ ...found, photo_ids: [] }] }, getQuestions], { textReviewId: reviewId }, 'PHOTO_REQUIRED'],
    [[own, getQuestions, { ...getReview, rows: [] }], { textReviewId: reviewId }, 'TEXT_REDACTION_REQUIRED'],
    [[own, getQuestions, { ...getReview, rows: [{ ...review, publishable: false }] }],
      { textReviewId: reviewId }, 'TEXT_REDACTION_REQUIRED'],
    [[own, getQuestions, getReview, { ...getPhotos, rows: [readyPhoto, { ...readyPhoto, upload_id: 'extra' }] }],
      { textReviewId: reviewId }, 'PHOTOS_NOT_READY'],
  ]) {
    const db = scriptedDb(...steps);
    await assert.rejects(publishPost(context(db), draftId, body, origin), { status: 422, code });
    db.assertDone();
  }
});

test('photo worker rejects bad sources and limits retries on processing failures', async () => {
  const job = { upload_id: imageId, content_type: 'image/png', source_version: 'v1', attempts: 1, post_type: 'found' };
  for (const [attempts, source, state, failure] of [
    [5, null, 'failed', 'PROCESSING_UNAVAILABLE'],
    [1, null, 'rejected', 'CHECKSUM_MISMATCH'],
    [1, Buffer.from('not an image'), 'rejected', 'INVALID_IMAGE'],
    [1, new Error('Synthetic source outage'), 'retry', null],
    [4, new Error('Synthetic source outage'), 'failed', 'PROCESSING_UNAVAILABLE'],
  ]) {
    const db = scriptedDb({ sql: /WITH due .*FOR UPDATE SKIP LOCKED/, rows: [{ ...job, attempts }] },
      state === 'retry'
        ? { sql: /SET lease_id = NULL, lease_until = NULL, next_attempt_at/,
          check: args => assert.equal(args[2], 2) }
        : { sql: /SET status = \$3, failure_code = \$4/,
          check: args => assert.deepEqual(args.slice(2, 4), [state, failure]) });
    const worker = createDraftImageWorker(db, { async readSource() {
      if (source instanceof Error) throw source;
      return source;
    } });
    assert.equal(await worker(), state);
    db.assertDone();
  }
});

test('draft routes preserve the owner projection and revision when creating and patching a draft', async t => {
  const draft = { ...found, photo_ids: [], public_location_label: 'Thư viện', updated_at: at };
  const ownerRead = { sql: /FROM public.post_drafts .*account_id = \$2 FOR SHARE/, rows: [draft] };
  const db = scriptedDb(
    { sql: /INSERT INTO public.post_drafts/, rows: [draft], check: args => assert.equal(args[12], accountId) },
    getQuestions, ownerRead, getQuestions,
    { ...own, rows: [draft] }, { sql: /FROM public.draft_photo_uploads/ },
    { sql: /UPDATE public.post_drafts .*revision = revision \+ 1/, rows: [{ ...draft, title: 'Ví xanh' }],
      check: args => assert.deepEqual([args[1], args[11], args[12]], ['Ví xanh', draftId, 'Thư viện']) },
    getQuestions,
    { ...own, rows: [draft] },
    { sql: /FROM public.draft_photo_uploads/ },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerPostDrafts(app, identity(db), origin);
  const headers = { authorization: 'Bearer ' + token };
  const base = '/api/v1/post-drafts';
  const url = base + '/' + draftId;
  const payload = { type: 'found', title: found.title, description: found.description, occurredAt: at.toISOString(),
    custody: found.custody, publicLocationLabel: draft.public_location_label };
  assert.equal((await app.inject({ method: 'POST', url: base, headers, payload: { ...payload, photoUploadIds: [imageId] } })).statusCode, 422);
  const create = await app.inject({ method: 'POST', url: base, headers, payload });
  assert.equal(create.statusCode, 201, create.body);
  assert.equal(create.json().publicLocationLabel, 'Thư viện');
  const read = await app.inject({ url, headers });
  assert.deepEqual(read.json().verificationQuestions, questions);
  const patched = await app.inject({ method: 'PATCH', url, headers, payload: { title: 'Ví xanh' } });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.equal(patched.json().title, 'Ví xanh');
  const foreign = await app.inject({ method: 'PATCH', url, headers, payload: { photoUploadIds: [imageId] } });
  assert.equal(foreign.statusCode, 422);
  db.assertDone();
});

test('draft review routes mask submitted content, preserve owner source and reject unredacted labels', async t => {
  const original = { ...found, public_location_label: 'Thư viện', description: found.description + ' test@example.test' };
  const ownerRead = { sql: /FROM public.post_drafts .*account_id = \$2 FOR SHARE/, rows: [original] };
  const ownerWrite = { ...own, rows: [original] };
  const reviewPreview = { ...review, descriptionPreview: found.description + ' [đã che]', publicLocationLabelPreview: 'Thư viện' };
  const db = scriptedDb(ownerWrite, ownerWrite,
    { sql: /INSERT INTO public.draft_text_reviews/, rows: [reviewPreview],
      check: args => assert.deepEqual(args.slice(3), [found.title, reviewPreview.descriptionPreview, 'assisted', true, 'Thư viện']) },
    ownerRead, { ...getReview, rows: [reviewPreview] }, getQuestions,
    { sql: /FROM public.draft_photo_uploads/, rows: [readyPhoto] },
    ownerRead, { ...getReview, rows: [reviewPreview] },
    ownerWrite, { ...getReview, rows: [reviewPreview] },
    ownerWrite, { ...getReview, rows: [reviewPreview] },
    { sql: /UPDATE public.draft_text_reviews.*mode = 'manual'/, rows: [{ ...reviewPreview, mode: 'manual' }],
      check: args => assert.equal(args[4], 'Thư viện') },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerPostDrafts(app, identity(db), origin);
  const headers = { authorization: 'Bearer ' + token };
  const base = '/api/v1/post-drafts/' + draftId + '/text-redaction-reviews';
  const url = base + '/' + reviewId;
  const send = (method, url, payload) => app.inject({ method, url, headers, payload });
  assert.equal((await send('POST', base, { title: 'stale', description: original.description })).statusCode, 409);
  const preview = await send('POST', base, { title: original.title, description: original.description });
  assert.equal(preview.statusCode, 201, preview.body);
  assert.equal(preview.json().descriptionPreview, reviewPreview.descriptionPreview);
  assert.deepEqual((await send('GET', url)).json().verificationQuestionWarnings, []);
  assert.equal((await send('GET', url + '/original-text')).json().description, original.description);
  const manual = { titlePreview: original.title, descriptionPreview: reviewPreview.descriptionPreview };
  assert.equal((await send('PUT', url + '/manual-redaction', { ...manual, publicLocationLabelPreview: 'test@example.test' })).statusCode, 422);
  const saved = await send('PUT', url + '/manual-redaction', manual);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().mode, 'manual');
  db.assertDone();
});

test('verification routes read and replace author questions and pass only public renditions to the provider', async t => {
  const base = '/api/v1/posts/found';
  const foundRow = { visibility: 'visible', description: 'Mô tả đã duyệt', status: 'open', verification_revision: '1' };
  const select = { sql: /FROM public.posts .*author_account_id = \$2/, rows: [foundRow] };
  const questionsQuery = { sql: /FROM public.published_verification_questions/, rows: questions };
  const photo = { sql: /SELECT rendition_key FROM public.published_post_photos/, rows: [{ rendition_key: 'public.webp' }] };
  const db = scriptedDb(select, { ...questionsQuery, rows: [] }, select, questionsQuery, select, questionsQuery,
    select, photo, select, photo,
    { sql: /FROM public.claim_submissions c JOIN/ });
  const app = Fastify();
  t.after(() => app.close());
  const proposed = ['Câu một?', 'Câu hai?', 'Câu ba?'];
  await registerVerificationRoutes(app, identity(db), async ({ description, images }) => {
    assert.equal(description, foundRow.description);
    assert.deepEqual(images, [Buffer.from('public')]);
    return proposed;
  }, { async readAvatar(key) { assert.equal(key, 'public.webp'); return Buffer.from('public'); } });
  const send = (method, suffix, payload) => app.inject({ method, url: base + suffix, payload,
    headers: { authorization: 'Bearer ' + token } });
  assert.equal((await send('GET', '/verification-questions')).statusCode, 404);
  assert.deepEqual((await send('GET', '/verification-questions')).json(), { questions });
  assert.deepEqual((await send('PUT', '/verification-questions', { questions: questions.map(q => q.text) })).json(), { questions });
  assert.deepEqual((await send('POST', '/verification-question-suggestions')).json(), { source: 'ai', questions: proposed });
  assert.equal((await send('GET', '/claims/missing')).statusCode, 404);
  db.assertDone();
});

test('draft uploads validate image grants, reuse matching grants and check the immutable version', async t => {
  const expires = new Date('2099-01-01T00:00:00Z');
  const sha256 = 'b'.repeat(64);
  const upload = { upload_id: imageId, status: 'pendingUpload', content_type: 'image/png', size_bytes: 20,
    sha256, form_fields: { fixture: 'grant' }, upload_expires_at: expires, confirmation_expires_at: expires, updated_at: at };
  const lookup = { sql: /SELECT \* FROM public.draft_photo_uploads WHERE draft_id = \$1 AND idempotency_key = \$2/ };
  const usage = { sql: /SELECT count\(\*\)::integer AS total/ };
  const ownUpload = { sql: /FROM public.draft_photo_uploads .*d.account_id = \$2 FOR UPDATE/, rows: [upload] };
  const db = scriptedDb(own, own, own, own, own, own, lookup, { ...usage, rows: [{ total: 0 }] },
    { sql: /INSERT INTO public.draft_photo_uploads/, rows: [upload] },
    own, { ...lookup, rows: [upload] }, own, { ...lookup, rows: [{ ...upload, size_bytes: 19 }] },
    own, lookup, { ...usage, rows: [{ total: 5 }] }, own, lookup, { ...usage, rows: [{ total: 0 }] },
    { ...ownUpload, rows: [{ ...upload, status: 'processing' }] },
    { ...ownUpload, rows: [{ ...upload, confirmation_expires_at: at }] },
    ownUpload, ownUpload,
    { sql: /UPDATE public.draft_photo_uploads SET source_version/, rows: [{ ...upload, status: 'processing' }],
      check: args => assert.deepEqual(args.slice(0, 2), [imageId, 'v1']) },
    { sql: /FROM public.draft_photo_uploads .*d.account_id = \$2 FOR SHARE/,
      rows: [{ ...upload, status: 'ready', rendition_key: 'ready.webp' }] },
  );
  let rejectGrant = false;
  const storage = {
    uploadEndpoint: origin + '/uploads',
    async upload(image, until) {
      assert.deepEqual([image.content_type, image.size_bytes, image.sha256, until], ['image/png', 20, sha256, expiresAt]);
      return rejectGrant ? null : { fields: upload.form_fields, expiration: expires };
    },
    async confirmVersion(image, version) {
      assert.equal(image.object_key, 'uploads/posts/' + imageId);
      return version === 'v1' ? version : null;
    },
    async signPostPreview(key) { assert.equal(key, 'ready.webp'); return origin + '/signed'; },
  };
  const app = Fastify();
  t.after(() => app.close());
  registerDraftUploads(app, identity(db), storage);
  const handlers = draftPhotoHandlers(identity(db), storage);
  app.get('/uploads/:uploadId', handlers.status);
  app.post('/uploads/:uploadId/confirmations', handlers.confirm);
  const headers = { authorization: 'Bearer ' + token, 'idempotency-key': 'fixture' };
  const grant = (payload, requestHeaders = headers) => app.inject({
    method: 'POST', url: '/api/v1/post-drafts/' + draftId + '/uploads', headers: requestHeaders, payload,
  });
  const valid = { contentType: 'image/png', sizeBytes: 20, sha256 };
  assert.equal((await grant(valid, { authorization: 'Bearer ' + token })).statusCode, 400);
  for (const field of ['contentType', 'sizeBytes', 'sha256']) {
    assert.equal((await grant({ ...valid, [field]: 'invalid' })).statusCode, 400, field);
  }
  assert.equal((await grant({ ...valid, sizeBytes: 10_000_001 })).statusCode, 422);
  assert.equal((await grant(valid)).statusCode, 201);
  assert.equal((await grant(valid)).statusCode, 201);
  assert.equal((await grant(valid)).statusCode, 409);
  assert.equal((await grant(valid)).statusCode, 422);
  rejectGrant = true;
  assert.equal((await grant(valid)).statusCode, 401);
  const url = '/uploads/' + imageId;
  const confirm = objectVersion => app.inject({ method: 'POST', url: url + '/confirmations',
    headers, payload: { objectVersion } });
  assert.equal((await confirm('')).statusCode, 400);
  assert.equal((await confirm('v1')).statusCode, 200);
  assert.equal((await confirm('v1')).statusCode, 409);
  assert.equal((await confirm('mismatch')).statusCode, 422);
  assert.equal((await confirm('v1')).statusCode, 202);
  const preview = await app.inject({ url, headers });
  assert.equal(preview.json().previewUrl, origin + '/signed');
  db.assertDone();
});

test('My Posts detail, location and history respect owner scope and paginate visible events', async t => {
  const row = { postId: 'post', type: 'lost', status: 'open', visibility: 'visible', pendingCount: 2 };
  const ownership = { sql: /SELECT post_id FROM public.posts WHERE author_account_id/, rows: [{ post_id: 'post' }] };
  const history = { sql: /LEFT JOIN LATERAL.*e.event_id/, rows: [
    { eventId: 'e2', type: 'claimSubmitted', occurredAt: at },
    { eventId: 'e1', type: 'claimSubmitted', occurredAt: at }, { eventId: null },
  ] };
  const returnActions = { isAuthor: true, canClose: true, canStartReturn: false, canReopen: false, activeReturnRequestId: null };
  const db = scriptedDb(
    { sql: /p.private_note AS "privateNote".*WHERE p.author_account_id/, rows: [row] },
    { sql: /FROM public.published_post_photos/ },
    { sql: /FROM public.posts p LEFT JOIN public.post_returns.*WHERE p.post_id = \$1/, rows: [returnActions] },
    { sql: /LEFT JOIN public.published_post_locations/, rows: [{ ...point, radius_m: 10 }] },
    { ...ownership, rows: [] }, ownership, history, ownership, { ...history, rows: [{ eventId: null }] },
    { sql: /FROM public.posts WHERE author_account_id/, error: new Error('Synthetic database outage') },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerMyPosts(app, identity(db), 'fixture-secret', origin);
  const base = '/api/v1/me/posts';
  const send = suffix => app.inject({ url: base + suffix, headers: { authorization: 'Bearer ' + token } });
  const detail = (await send('/post')).json();
  assert.equal(detail.newResponseCount, 2);
  assert.deepEqual(detail.returnActions, returnActions);
  assert.deepEqual((await send('/post/location')).json(), { location: { kind: 'circle', center: point, radiusM: 10 } });
  assert.equal((await send('/foreign/interaction-history')).statusCode, 404);
  const first = (await send('/post/interaction-history?limit=1')).json();
  assert.deepEqual(first.items.map(item => item.eventId), ['e2']);
  assert.ok(first.nextCursor);
  const next = await send('/post/interaction-history?limit=1&cursor=' + encodeURIComponent(first.nextCursor));
  assert.deepEqual(next.json(), { items: [], nextCursor: null });
  assert.equal((await send('')).statusCode, 503);
  db.assertDone();
});

test('My Posts keeps a returned Found photo private and available to its author', async t => {
  const row = { postId: 'returned', type: 'found', status: 'returned', visibility: 'visible', pendingCount: 0 };
  const returnedPhoto = { post_id: row.postId, image_id: imageId, rendition_key: 'renditions/returned.webp', is_public: false };
  const db = scriptedDb(
    { sql: /FROM public.posts WHERE author_account_id/, rows: [row] },
    { sql: /FROM public.published_post_photos.*WHERE post.author_account_id/, rows: [returnedPhoto] },
    { sql: /p.private_note AS "privateNote".*WHERE p.author_account_id/, rows: [row] },
    { sql: /FROM public.published_post_photos.*WHERE post.author_account_id/, rows: [returnedPhoto] },
    { sql: /FROM public.posts p LEFT JOIN public.post_returns.*WHERE p.post_id = \$1/, rows: [{ isAuthor: true }] },
    { sql: /p.private_note AS "privateNote".*WHERE p.author_account_id/, rows: [] },
    { sql: /FROM public.public_post_renditions WHERE post_id/, rows: [] },
  );
  const storage = {
    signPostPreview: async (key, type, expires) => {
      assert.deepEqual([key, type, expires], [returnedPhoto.rendition_key, 'image/webp', expiresAt]);
      return origin + '/_media/preview?token=test';
    },
  };
  const app = Fastify();
  t.after(() => app.close());
  await registerMyPosts(app, identity(db), 'fixture-secret', origin, storage);
  registerPublicPostPhotos(app, db, storage);
  const getOwner = suffix => app.inject({ url: '/api/v1/me/posts' + suffix, headers: { authorization: 'Bearer ' + token } });
  const list = await getOwner('?type=found');
  const detail = await getOwner('/returned');
  assert.equal(list.statusCode, 200);
  assert.equal(detail.statusCode, 200);
  const photos = [{ imageId, url: origin + '/_media/preview?token=test' }];
  assert.deepEqual(list.json().items[0].photos, photos);
  assert.deepEqual(detail.json().photos, photos);
  assert.equal(detail.headers['cache-control'], 'no-store');
  assert.equal((await getOwner('/other-owned-post')).statusCode, 404);
  const publicPhoto = await app.inject({ url: '/api/v1/posts/returned/photos/' + imageId });
  assert.equal(publicPhoto.statusCode, 404);
  db.assertDone();
});

test('draft questions replace rows in order, increment revision and retain the reviewed text', async t => {
  const db = scriptedDb(own,
    { sql: /DELETE FROM public.draft_verification_questions/, check: args => assert.deepEqual(args, [draftId]) },
    { sql: /INSERT INTO public.draft_verification_questions/,
      check: ([id, order, , text]) => assert.deepEqual([id, order, text], [draftId, 1, questions[0].text]) },
    { sql: /UPDATE public.post_drafts SET revision = revision \+ 1/ },
    { sql: /INSERT INTO public.draft_text_reviews.*SELECT draft_id, revision \+ 1/,
      check: args => assert.deepEqual(args.slice(0, 2), [draftId, found.revision]) },
    getQuestions,
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerPostDrafts(app, identity(db), origin);
  const response = await app.inject({ method: 'PUT', url: '/api/v1/post-drafts/' + draftId + '/verification-questions',
    headers: { authorization: 'Bearer ' + token }, payload: { questions: [questions[0].text] } });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), { questions });
  db.assertDone();
});

test('draft suggestions read only the current publishable review and ready photo rendition', async t => {
  const readDraft = { sql: /FROM public.post_drafts .*account_id = \$2 FOR SHARE/, rows: [found] };
  const readReview = { sql: /FROM public.draft_text_reviews WHERE draft_id = \$1 AND revision = \$2 AND publishable/,
    rows: [review], check: args => assert.deepEqual(args, [draftId, found.revision]) };
  const readPhotos = { sql: /FROM public.draft_photo_uploads/,
    rows: [readyPhoto, { ...readyPhoto, status: 'pendingUpload', rendition_key: 'unready' }] };
  const db = scriptedDb(readDraft, readReview, readPhotos, readDraft, readReview, readPhotos);
  const app = Fastify();
  t.after(() => app.close());
  const proposed = ['Có dấu gì?', 'Mặt sau thế nào?', 'Chất liệu gì?'];
  await registerPostDrafts(app, identity(db), origin, {
    async readAvatar(key) { assert.equal(key, readyPhoto.rendition_key); return Buffer.from('ready'); },
  }, async input => {
    assert.deepEqual(input, { description: review.descriptionPreview, images: [Buffer.from('ready')] });
    return proposed;
  });
  const response = await app.inject({ method: 'POST',
    url: '/api/v1/post-drafts/' + draftId + '/verification-question-suggestions', headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), { source: 'ai', questions: proposed });
  db.assertDone();
});

test('draft publication route carries its service result and location through to the author', async t => {
  const lost = { ...found, type: 'lost', custody: null, photo_ids: [], occurred_until: at,
    location: { kind: 'circle', center: point, radiusM: 20 } };
  const db = scriptedDb({ ...own, rows: [lost] }, { ...getPhotos, rows: [] },
    { sql: /INSERT INTO public.posts / }, { sql: /INSERT INTO public.published_post_locations/ },
    { sql: /INSERT INTO public.post_match_outbox/ }, { sql: /UPDATE public.post_drafts SET published_post_id/ });
  const app = Fastify();
  t.after(() => app.close());
  await registerPostDrafts(app, identity(db), origin);
  const response = await app.inject({ method: 'POST', url: '/api/v1/post-drafts/' + draftId + '/publications',
    headers: { authorization: 'Bearer ' + token }, payload: {} });
  assert.equal(response.statusCode, 201, response.body);
  assert.equal(response.headers.location, '/api/v1/me/posts/' + response.json().postId);
  db.assertDone();
});

test('draft field validation rejects a Lost end time before its start', () => {
  assert.throws(() => draftFields({ type: 'lost', title: 'Ví', description: 'Ví xanh',
    occurredAt: at.toISOString(), occurredUntil: new Date(+at - 1).toISOString() }),
  { status: 400, field: 'occurredUntil', code: 'INVALID_DATE_RANGE' });
});

test('draft review omits question warnings when the attached photo is still processing', async t => {
  const db = scriptedDb({ sql: /FROM public.post_drafts .*FOR SHARE/, rows: [found] }, getReview, getQuestions,
    { sql: /FROM public.draft_photo_uploads/, rows: [{ ...readyPhoto, status: 'processing' }] });
  const app = Fastify();
  t.after(() => app.close());
  await registerPostDrafts(app, identity(db), origin);
  const response = await app.inject({ url: '/api/v1/post-drafts/' + draftId + '/text-redaction-reviews/' + reviewId,
    headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().verificationQuestionWarnings, undefined);
  db.assertDone();
});

test('publishPost propagates a stale revision conflict before any write', async () => {
  const db = scriptedDb(own, getQuestions, { ...getReview, rows: [{ ...review, revision: 1 }] });
  await assert.rejects(publishPost(context(db), draftId, { textReviewId: reviewId }, origin), { status: 409 });
  db.assertDone();
});

test('neutral-color photos do not create a color clue', async () => {
  const sharp = createRequire(new URL('../apps/core/package.json', import.meta.url))('sharp');
  const source = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } }).png().toBuffer();
  const job = { upload_id: imageId, content_type: 'image/png', source_version: 'v1', attempts: 1, post_type: 'found' };
  const db = scriptedDb({ sql: /WITH due /, rows: [job] },
    { sql: /SET status = \$3/, check: args => assert.deepEqual([args[2], args[5]], ['ready', []]) });
  assert.equal(await createDraftImageWorker(db, { async readSource() { return source; }, async writeAvatar() {} })(), 'ready');
  db.assertDone();
});

test('malformed JSON and dependency failures at the draft HTTP boundary use problem responses', async t => {
  const error = new Error('Synthetic dependency outage');
  const app = Fastify();
  t.after(() => app.close());
  registerDraftErrors(app);
  app.post('/draft', draftHandler(identity(scriptedDb()), true, async () => { throw error; }));
  app.get('/unexpected', async () => { throw error; });
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  assert.equal((await app.inject({ method: 'POST', url: '/draft', headers, payload: '{' })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/draft', headers, payload: '{}' })).statusCode, 503);
  assert.equal((await app.inject({ url: '/unexpected' })).statusCode, 503);
});

test('My Posts returns 400 when a correctly scoped cursor payload cannot be decoded', async t => {
  const secret = 'fixture-secret';
  const prefix = JSON.stringify(['uc08-v1', 'listMyPosts', accountId, 'found', 'publishedAt:postId:desc', 20]) + '.';
  const payload = Buffer.from('not-json').toString('base64url');
  const signature = createHmac('sha256', secret).update(prefix + payload).digest('base64url');
  const app = Fastify();
  t.after(() => app.close());
  await registerMyPosts(app, identity(scriptedDb()), secret, origin);
  const response = await app.inject({ url: '/api/v1/me/posts?type=found&cursor=' + payload + '.' + signature,
    headers: { authorization: 'Bearer ' + token } });
  assert.equal(response.statusCode, 400);
});

test('public post photo returns a temporary failure if its rendition store fails', async t => {
  const db = scriptedDb({ sql: /FROM public.public_post_renditions/, rows: [{ rendition_key: 'fixture.webp' }] });
  const app = Fastify();
  t.after(() => app.close());
  registerPublicPostPhotos(app, db, { async readAvatar() { throw new Error('Synthetic store outage'); } });
  const response = await app.inject({ url: '/api/v1/posts/found/photos/photo' });
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
  db.assertDone();
});
