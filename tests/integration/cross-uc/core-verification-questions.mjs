import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'campus-uc07';
const password = 'synthetic-test-uc07-password';
const unique = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const q = 'Góc trong ví có dấu vết riêng ở đâu?';
const q2 = 'Móc?';

function sql(statement) {
  return execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

function request(path, token, method = 'GET', body, headers = {}) {
  return fetch(new URL('/api/v1/' + path, gateway), { method, signal: AbortSignal.timeout(15000), redirect: 'error',
    headers: { ...headers, ...(token && { Authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
}

async function api(path, status, token, method, body, headers) {
  const response = await request(path, token, method, body, headers);
  assert.equal(response.status, status, `${method ?? 'GET'} ${path}`);
  return response;
}

async function login(email) {
  return (await (await api('auth/sessions', 200, undefined, 'POST', { email, password })).json()).accessToken;
}

async function account(email = `uc07-${randomUUID()}@example.test`) {
  await api('accounts', 202, undefined, 'POST', { email, password });
  for (let i = 0; i < 40; i++) {
    const { messages } = await (await fetch(mailbox + '/api/v1/messages?limit=100', { signal: AbortSignal.timeout(5000) })).json();
    const mail = messages.find(message => message.To.some(address => address.Address === email));
    if (mail) {
      const detail = await (await fetch(mailbox + '/api/v1/message/' + encodeURIComponent(mail.ID), { signal: AbortSignal.timeout(5000) })).json();
      const token = detail.Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
      assert.ok(token);
      await api('email-verifications', 204, undefined, 'POST', { token });
      return login(email);
    }
    await delay(400);
  }
  assert.fail('Verification email did not arrive');
}

assert.equal(sql("SELECT version FROM public.schema_migrations WHERE version = '011'"), '011');
const unrelatedEmail = `uc15-${randomUUID()}@example.test`;
const [owner, claimant, unrelated] = await Promise.all([account(), account(), account(unrelatedEmail)]);

const sharp = createRequire(new URL('../../../apps/core/package.json', import.meta.url))('sharp');

async function attachFixturePhoto(base) {
  const bytes = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#f00' } }).jpeg().toBuffer();
  const descriptor = { contentType: 'image/jpeg', sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const grant = await (await api(base + '/uploads', 201, owner, 'POST', descriptor, { 'Idempotency-Key': randomUUID() })).json();
  const form = new FormData();
  for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
  form.append('file', new Blob([bytes], { type: descriptor.contentType }), 'fixture.jpg');
  const uploaded = await fetch(grant.uploadUrl, { method: 'POST', body: form, signal: AbortSignal.timeout(15_000) });
  assert.ok(uploaded.ok);
  const path = 'uploads/' + grant.uploadId;
  const version = uploaded.headers.get('x-amz-version-id');
  await api(path + '/confirmations', 202, owner, 'POST', version ? { objectVersion: version } : {});
  await api(base, 200, owner, 'PATCH', { photoUploadIds: [grant.uploadId] });

  for (let attempt = 0; attempt < 48; attempt++) {
    const { status } = await (await api(path, 200, owner)).json();
    if (status === 'ready') return;
    assert.equal(status, 'processing');
    await delay(350);
  }
  assert.fail('Fixture photo did not become ready');
}

async function draftAndPublish() {
  const fields = { type: 'found', title: 'Ví thử UC07', description: 'Một chiếc ví được tìm thấy ở thư viện.',
    occurredAt: new Date().toISOString(), custody: 'heldByFinder',
    location: { kind: 'point', point: { latitude: 21.037, longitude: 105.782 } } };
  const draft = await (await api('post-drafts', 201, owner, 'POST', fields)).json();
  const base = 'post-drafts/' + draft.draftId;
  const fallback = await (await api(base + '/verification-question-suggestions', 200, owner, 'POST')).json();
  assert.equal(fallback.source, 'categoryTemplate');
  await attachFixturePhoto(base);
  await api(base + '/verification-questions', 200, owner, 'PUT', { questions: [q] });
  const { reviewId: firstReviewId } = await (await api(base + '/text-redaction-reviews', 201, owner, 'POST',
    { title: fields.title, description: fields.description })).json();
  const descriptionPreview = 'Một chiếc ví được tìm thấy ở khu vực đã che.';
  await api(base + '/text-redaction-reviews/' + firstReviewId + '/manual-redaction', 200, owner, 'PUT',
    { titlePreview: fields.title, descriptionPreview });
  await api(base + '/verification-questions', 200, owner, 'PUT', { questions: [q] });
  const { reviewId, mode } = await (await api(base + '/text-redaction-reviews', 201, owner, 'POST',
    { title: fields.title, description: fields.description })).json();
  assert.notEqual(reviewId, firstReviewId);
  assert.equal(mode, 'manual');
  const reviewed = await (await api(base + '/text-redaction-reviews/' + reviewId, 200, owner)).json();
  assert.equal(reviewed.descriptionPreview, descriptionPreview);
  return (await (await api(base + '/publications', 201, owner, 'POST', { textReviewId: reviewId })).json()).postId;
}

const postId = await draftAndPublish();
assert.ok(unique.test(postId));
const base = 'posts/' + postId;
const endpoint = base + '/verification-questions';
const getQuestions = async (path, token) => (await (await api(path, 200, token)).json()).questions;
const first = await getQuestions(endpoint, owner);
assert.equal(first[0].text, q);
await api(endpoint, 401);
await api(endpoint, 404, claimant);
await api(endpoint, 404, claimant, 'PUT', { questions: [q2] });
await api(base + '/claim-questions', 404, owner);
assert.equal((await api(endpoint, 200, owner)).headers.get('cache-control'), 'no-store');
assert.equal((await (await api(base, 200)).json()).verificationQuestions, undefined);
for (const questions of [[], [q, q, q, q], [''], ['x'.repeat(201)], [' '.repeat(10)], [q + '\0']]) {
  await api(endpoint, 400, owner, 'PUT', { questions });
}
await api(endpoint, 400, owner, 'PUT', { questions: [q], correctAnswer: 'fixture' });
assert.deepEqual(await getQuestions(endpoint, owner), first);
const suggested = await (await api(base + '/verification-question-suggestions', 200, owner, 'POST')).json();
assert.equal(suggested.source, 'categoryTemplate');
assert.deepEqual(await getQuestions(endpoint, owner), first);

const answer = questionId => ({ answers: [{ questionId, answer: 'Nằm ngay cạnh đường chỉ.' }] });
await api(base + '/claims', 422, claimant, 'POST', answer(randomUUID()));
const next = (await (await api(endpoint, 200, owner, 'PUT', { questions: [q2] })).json()).questions;
assert.notEqual(next[0].questionId, first[0].questionId);
await api(base + '/claims', 422, claimant, 'POST', answer(first[0].questionId));
assert.deepEqual(await getQuestions(base + '/claim-questions', claimant), next);

const [claimWrite, editWrite] = await Promise.all([
  request(base + '/claims', claimant, 'POST', answer(next[0].questionId)),
  request(endpoint, owner, 'PUT', { questions: [q] }),
]);
let claim;
if (claimWrite.status === 201) {
  assert.equal(editWrite.status, 409);
  claim = await claimWrite.json();
} else {
  assert.equal(claimWrite.status, 422);
  assert.equal(editWrite.status, 200);
  const current = (await editWrite.json()).questions;
  claim = await (await api(base + '/claims', 201, claimant, 'POST', answer(current[0].questionId))).json();
}
assert.ok(unique.test(claim.claimId));
const claimPath = base + '/claims/' + claim.claimId;
assert.deepEqual(await (await api(claimPath, 200, claimant)).json(), claim);
assert.deepEqual(await (await api(claimPath, 200, owner)).json(), claim);
await api(claimPath, 404, unrelated);
for (const status of ['pending', 'withdrawn', 'expired', 'rejected']) {
  sql(`UPDATE public.post_interactions SET status = '${status}' WHERE interaction_kind = 'claim' AND interaction_id = '${claim.claimId}'`);
  const blocked = await (await api(endpoint, 409, owner, 'PUT', { questions: [q2] })).json();
  assert.equal(blocked.code, 'VERIFICATION_QUESTIONS_LOCKED');
}
const lockedSuggestion = await (await api(base + '/verification-question-suggestions', 409, owner, 'POST')).json();
assert.equal(lockedSuggestion.code, 'VERIFICATION_QUESTIONS_LOCKED');
const [lockedQuestion] = await getQuestions(endpoint, owner);
for (let attempt = 0; attempt < 2; attempt++) {
  const submitted = await (await api(base + '/claims', 201, claimant, 'POST', answer(lockedQuestion.questionId))).json();
  assert.ok(unique.test(submitted.claimId));
  sql(`UPDATE public.post_interactions SET status = 'rejected' WHERE interaction_kind = 'claim' AND interaction_id = '${submitted.claimId}'`);
}
await api(base + '/claim-questions', 409, claimant);
const rateLimit = await api(base + '/claims', 429, claimant, 'POST', answer(lockedQuestion.questionId));
assert.ok(Number(rateLimit.headers.get('retry-after')) > 0);
assert.equal((await rateLimit.json()).code, 'CLAIM_ATTEMPT_LIMIT');

const otherSession = await login(unrelatedEmail);
const submissions = await Promise.all([unrelated, otherSession].map(token =>
  request(base + '/claims', token, 'POST', answer(lockedQuestion.questionId))));
assert.deepEqual(submissions.map(response => response.status).sort(), [201, 409]);
const receipt = submissions.find(response => response.status === 201);
const winningClaim = await receipt.json();
assert.ok(unique.test(winningClaim.claimId));
assert.equal(receipt.headers.get('location'), '/api/v1/' + base + '/claims/' + winningClaim.claimId);
assert.equal((await submissions.find(response => response.status === 409).json()).code, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');
assert.equal(sql(`SELECT count(*) FROM public.post_interaction_events e
  JOIN public.post_interactions i USING (interaction_kind, interaction_id, post_id)
  WHERE e.post_id = '${postId}' AND e.event_type = 'claimSubmitted' AND i.sender_account_id = (
    SELECT sender_account_id FROM public.post_interactions WHERE interaction_id = '${winningClaim.claimId}'
  )`), '1');
assert.equal(sql(`SELECT count(*) FROM public.activity_notification_outbox o JOIN public.posts p
  ON p.post_id = '${postId}' AND o.recipient_account_id = p.author_account_id
  WHERE o.event = 'newClaim' AND o.resource_id = '${winningClaim.claimId}'`), '1');

sql(`UPDATE public.post_interaction_events SET occurred_at = clock_timestamp() - interval '720 hours' + interval '20 seconds'
  WHERE interaction_id = '${claim.claimId}' AND event_type = 'claimSubmitted'`);
const nearBoundary = await api(base + '/claims', 429, claimant, 'POST', answer(lockedQuestion.questionId));
const retryAfter = Number(nearBoundary.headers.get('retry-after'));
assert.ok(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 20);
sql(`UPDATE public.post_interaction_events SET occurred_at = clock_timestamp() - interval '720 hours'
  WHERE interaction_id = '${claim.claimId}' AND event_type = 'claimSubmitted'`);
await api(base + '/claim-questions', 200, claimant);
await api(base + '/claims', 201, claimant, 'POST', answer(lockedQuestion.questionId));
console.log('UC07 question lock and UC15 authorization, concurrent submissions, outbox and rolling quota passed.');
