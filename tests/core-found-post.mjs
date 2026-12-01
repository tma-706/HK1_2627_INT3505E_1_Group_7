import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'campus-uc06';
const sharp = createRequire(new URL('../apps/core/package.json', import.meta.url))('sharp');
const password = 'fixture-found-post-password';

function sql(statement) {
  return execFileSync('docker', ['exec', '-i', `${project}-db-1`, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

function assertMatchEvent(postId, draftId) {
  const result = sql(`SELECT count(*) = 1 FROM public.post_match_outbox o
    JOIN public.post_drafts d ON d.published_post_id = o.post_id AND d.revision = o.revision
    WHERE o.post_id = '${postId}' AND d.draft_id = '${draftId}' AND o.event_id IS NOT NULL`);
  assert.equal(result, 't');
  assert.equal(sql(`SELECT count(*) FROM public.post_match_outbox WHERE post_id = '${postId}'`), '1');
}

function request(path, { method = 'GET', token, body, headers } = {}) {
  return fetch(new URL('/api/v1/' + path, gateway), {
    method, signal: AbortSignal.timeout(15_000), redirect: 'error',
    headers: { ...headers, ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body),
  });
}

async function api(path, status, options) {
  const response = await request(path, options);
  assert.equal(response.status, status, `${options?.method ?? 'GET'} ${path.split('/')[0]}`);
  return response;
}

async function account() {
  const email = `uc06-${randomUUID()}@example.test`;
  await api('accounts', 202, { method: 'POST', body: { email, password } });
  for (let attempt = 0; attempt < 40; attempt++) {
    const { messages } = await (await fetch(mailbox + '/api/v1/messages?limit=100', { signal: AbortSignal.timeout(5_000) })).json();
    const mail = messages.find(value => value.To.some(address => address.Address === email));
    if (mail) {
      const body = await (await fetch(mailbox + '/api/v1/message/' + encodeURIComponent(mail.ID))).json();
      const token = body.Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
      assert.ok(token);
      await api('email-verifications', 204, { method: 'POST', body: { token } });
      const { accessToken } = await (await api('auth/sessions', 200, { method: 'POST', body: { email, password } })).json();
      return accessToken;
    }
    await delay(400);
  }
  assert.fail('Verification email did not arrive');
}

async function awaitState(uploadId, token, expected) {
  for (let attempt = 0; attempt < 48; attempt++) {
    const view = await (await api('uploads/' + uploadId, 200, { token })).json();
    if (view.status === expected) return view;
    assert.equal(view.status, 'processing');
    await delay(350);
  }
  assert.fail('Image processing did not finish');
}

assert.equal(sql("SELECT version FROM public.schema_migrations WHERE version = '009'"), '009');
const [owner, other] = await Promise.all([account(), account()]);
const body = { type: 'found', title: 'Ví xanh báo nhặt', description: 'Một chiếc ví xanh được tìm thấy ở thư viện.',
  occurredAt: new Date().toISOString(), custody: 'heldByFinder', privateNote: `Private fixture ${randomUUID()}` };
const created = await api('post-drafts', 201, { method: 'POST', token: owner, body });
assert.equal(created.headers.get('cache-control'), 'no-store');
const draft = await created.json();
assert.equal(draft.categoryId, 'uncategorized');
assert.equal(draft.location, null);
const base = 'post-drafts/' + draft.draftId;
assert.equal(created.headers.get('location'), '/api/v1/' + base);
assert.equal((await api(base, 401)).headers.get('www-authenticate'), 'Bearer');
assert.equal((await api(base, 404, { token: other })).headers.get('cache-control'), 'no-store');
await api(base + '/publications', 422, { method: 'POST', token: owner, body: { textReviewId: randomUUID() } });
await api(base, 200, { method: 'PATCH', token: owner, body: { location: {
  kind: 'point', point: { latitude: 21.037, longitude: 105.782 },
} } });
await api(base + '/verification-questions', 400, { method: 'PUT', token: owner, body: { questions: [] } });
await api(base + '/verification-questions', 200, { method: 'PUT', token: owner, body: { questions: ['Chiếc ví màu gì?'] } });

const bytes = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ff0000' } })
  .jpeg().withExif({ IFD0: { Artist: 'Synthetic fixture' } }).toBuffer();
const descriptor = { contentType: 'image/jpeg', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
const grantRequest = { method: 'POST', token: owner, headers: { 'Idempotency-Key': randomUUID() }, body: descriptor };
const grant = await (await api(base + '/uploads', 201, grantRequest)).json();
assert.deepEqual(await (await api(base + '/uploads', 201, grantRequest)).json(), grant);
const form = new FormData();
for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
form.append('file', new Blob([bytes], { type: descriptor.contentType }), 'fixture.jpg');
const upload = await fetch(grant.uploadUrl, { method: 'POST', body: form, signal: AbortSignal.timeout(15_000) });
assert.ok(upload.ok);
const version = upload.headers.get('x-amz-version-id');
const confirmation = { method: 'POST', token: owner, body: version ? { objectVersion: version } : {} };
await api(`uploads/${grant.uploadId}/confirmations`, 202, confirmation);
await api(`uploads/${grant.uploadId}/confirmations`, 200, confirmation);
const awaiting = await awaitState(grant.uploadId, owner, 'awaitingRedaction');
assert.ok(awaiting.previewUrl);
await api(`uploads/${grant.uploadId}`, 404, { token: other });
await api(base, 200, { method: 'PATCH', token: owner, body: { photoUploadIds: [grant.uploadId] } });
await api(`uploads/${grant.uploadId}/redaction-regions`, 202, {
  method: 'PUT', token: owner, body: { regions: [{ x: 0, y: 0, width: 1, height: 1 }] },
});
const ready = await awaitState(grant.uploadId, owner, 'ready');
const readyPreview = await fetch(ready.previewUrl, { signal: AbortSignal.timeout(10_000) });
assert.equal(readyPreview.status, 200);

const { reviewId } = await (await api(base + '/text-redaction-reviews', 201, { method: 'POST', token: owner,
  body: { title: body.title, description: body.description },
})).json();
const preview = await (await api(base + '/text-redaction-reviews/' + reviewId, 200, { token: owner })).json();
assert.equal(preview.verificationQuestionWarnings[0].code, 'VERIFICATION_QUESTION_TOO_EASY');

// The last draft update follows the outbox insert. Fail only this fixture's publish.
const publishFault = 'qa_publish_' + randomUUID().replaceAll('-', '');
sql(`BEGIN;
  CREATE FUNCTION public.${publishFault}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic publish rollback'; END; $$;
  CREATE TRIGGER ${publishFault} BEFORE UPDATE OF published_post_id ON public.post_drafts
    FOR EACH ROW WHEN (NEW.draft_id = '${draft.draftId}'::uuid AND NEW.published_post_id IS NOT NULL)
    EXECUTE FUNCTION public.${publishFault}();
  COMMIT;`);
try {
  await api(base + '/publications', 503, { method: 'POST', token: owner, body: { textReviewId: reviewId } });
  assert.equal(sql(`SELECT count(*) FROM public.post_drafts WHERE draft_id = '${draft.draftId}' AND published_post_id IS NULL`), '1');
  assert.equal(sql(`SELECT count(*) FROM public.posts WHERE author_account_id =
    (SELECT account_id FROM public.post_drafts WHERE draft_id = '${draft.draftId}')`), '0');
} finally {
  sql(`BEGIN; DROP TRIGGER ${publishFault} ON public.post_drafts; DROP FUNCTION public.${publishFault}(); COMMIT;`);
}

const publications = await Promise.all([1, 2].map(() => request(base + '/publications', {
  method: 'POST', token: owner, body: { textReviewId: reviewId },
})));
assert.deepEqual(publications.map(response => response.status).sort(), [201, 409]);
const published = await publications.find(response => response.status === 201).json();
assert.equal(published.privateNote, body.privateNote);
assert.equal(published.status, 'open');
assert.equal(published.visibility, 'visible');
await api(base + '/publications', 409, { method: 'POST', token: owner, body: { textReviewId: reviewId } });
assertMatchEvent(published.postId, draft.draftId);

const publicPost = await (await api('posts/' + published.postId, 200)).json();
assert.equal(publicPost.privateNote, undefined);
assert.equal(publicPost.location, undefined);
assert.equal(publicPost.photos.length, 1);
const photo = await fetch(publicPost.photos[0].url, { signal: AbortSignal.timeout(10_000) });
assert.equal(photo.status, 200);
assert.equal(photo.headers.get('content-type'), 'image/webp');
assert.equal(photo.headers.get('cache-control'), 'no-store');
assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).exif, undefined);
sql(`UPDATE public.posts SET visibility = 'hidden' WHERE post_id = '${published.postId}' AND status = 'open'`);
assert.equal((await fetch(publicPost.photos[0].url, { signal: AbortSignal.timeout(10_000) })).status, 404);
console.log('UC-06 Gateway draft, verification, versioned media, publication, outbox and public projection passed.');

assert.equal(sql("SELECT version FROM public.schema_migrations WHERE version = '010'"), '010');
const lostText = `UC05 private fixture ${randomUUID()}`;
const lost = await (await api('post-drafts', 201, { method: 'POST', token: owner, body: {
  type: 'lost', title: 'Ví bị mất', description: lostText, occurredAt: new Date().toISOString(),
} })).json();
const lostPath = 'post-drafts/' + lost.draftId;
assert.equal(lost.categoryId, 'uncategorized');
assert.deepEqual(lost.verificationQuestions, []);
await api(lostPath, 404, { token: other });
await api(lostPath + '/verification-questions', 404, { method: 'PUT', token: owner, body: { questions: ['Câu hỏi mẫu'] } });
await api(lostPath + '/publications', 422, { method: 'POST', token: owner, body: {} });
const circle = { kind: 'circle', center: { latitude: 21.037, longitude: 105.782 }, radiusM: 60 };
await api(lostPath, 200, { method: 'PATCH', token: owner, body: { location: circle } });

const lostGrant = await (await api(lostPath + '/uploads', 201, { ...grantRequest,
  headers: { 'Idempotency-Key': randomUUID() } })).json();
const lostForm = new FormData();
for (const [name, value] of Object.entries(lostGrant.formFields)) lostForm.append(name, value);
lostForm.append('file', new Blob([bytes], { type: descriptor.contentType }), 'lost.jpg');
const lostUpload = await fetch(lostGrant.uploadUrl, { method: 'POST', body: lostForm, signal: AbortSignal.timeout(15_000) });
assert.ok(lostUpload.ok);
const lostVersion = lostUpload.headers.get('x-amz-version-id');
const lostConfirmation = { method: 'POST', token: owner, body: lostVersion ? { objectVersion: lostVersion } : {} };
await api(`uploads/${lostGrant.uploadId}/confirmations`, 202, lostConfirmation);
await api(`uploads/${lostGrant.uploadId}/confirmations`, 200, lostConfirmation);
const privatePreview = await awaitState(lostGrant.uploadId, owner, 'ready');
assert.equal(privatePreview.redactionMode, null);
assert.ok(privatePreview.previewUrl);
await api(lostPath, 200, { method: 'PATCH', token: owner, body: { photoUploadIds: [lostGrant.uploadId] } });

const lostAttempts = await Promise.all([1, 2].map(() => request(lostPath + '/publications', {
  method: 'POST', token: owner, body: {},
})));
assert.deepEqual(lostAttempts.map(response => response.status).sort(), [201, 409]);
const won = lostAttempts.find(response => response.status === 201);
const lostPost = await won.json();
assert.equal(lostPost.description, lostText);
assert.equal(won.headers.get('location'), '/api/v1/me/posts/' + lostPost.postId);
assert.equal(won.headers.get('cache-control'), 'no-store');
assertMatchEvent(lostPost.postId, lost.draftId);
assert.equal(sql(`SET ROLE core_reader; SELECT count(*) FROM public.posts WHERE post_id = '${lostPost.postId}'`), '0');
assert.equal(sql(`SET ROLE core_reader; SELECT count(*) FROM public.public_post_renditions WHERE post_id = '${lostPost.postId}'`), '0');
await api('posts/' + lostPost.postId, 404);
await api('posts/' + lostPost.postId + '/photos/' + lostGrant.uploadId, 404);
assert.deepEqual(await (await api('posts?type=lost', 200)).json(), { items: [], nextCursor: null });
await api('me/posts/' + lostPost.postId, 404, { token: other });
assert.deepEqual(await (await api('me/posts/' + lostPost.postId + '/location', 200, { token: owner })).json(), { location: circle });
const own = await (await api('me/posts/' + lostPost.postId, 200, { token: owner })).json();
assert.equal(own.photos.length, 1);
const lostPhoto = await fetch(own.photos[0].url, { signal: AbortSignal.timeout(10_000) });
assert.equal(lostPhoto.status, 200);
assert.match(lostPhoto.headers.get('cache-control'), /no-store/);
assert.equal((await sharp(Buffer.from(await lostPhoto.arrayBuffer())).metadata()).exif, undefined);
console.log('UC-05 Gateway private draft, photo, transaction, outbox and public isolation passed.');
