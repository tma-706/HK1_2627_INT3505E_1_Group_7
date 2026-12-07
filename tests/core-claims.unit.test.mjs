import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import { registerClaimConversationRoutes } from '../apps/core/dist/modules/claims/claim-conversation-routes.js';
import { listMyClaims } from '../apps/core/dist/modules/claims/claim-decisions.js';
import { registerVerificationRoutes } from '../apps/core/dist/modules/posts/verification-routes.js';
import {
  claimQuestions, readVerificationClaim, submitVerificationClaim,
} from '../apps/core/dist/modules/claims/verification-claims.js';
import { scriptedDb } from './support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const quotaCutoff = new Date('2026-11-04T03:00:00Z');
const postId = 'found-post';
const claimant = 'member-1';
const author = 'member-2';
const questions = [{ questionId: 'q1', text: 'Mặt sau có dấu gì?' }];
const answer = { questionId: 'q1', answer: 'Có một vết xước' };
const threeQuestions = [...questions,
  { questionId: 'q2', text: 'Viền có màu gì?' }, { questionId: 'q3', text: 'Bên trong có gì?' }];
const threeAnswers = [answer,
  { questionId: 'q2', answer: 'Xanh dương' }, { questionId: 'q3', answer: 'Một nhãn vải' }];
const eligible = [
  { sql: /SELECT .* FROM public.posts .*type = 'found' AND author_account_id <> \$2 AND visibility = 'visible' FOR (SHARE|UPDATE)$/,
    rows: [{ status: 'open', author_account_id: author }],
    check: args => assert.deepEqual(args, [postId, claimant]) },
  { sql: /SELECT 1 FROM public.post_interactions.*status = 'approved' OR \(status = 'pending' AND sender_account_id = \$2\)/,
    check: args => assert.deepEqual(args, [postId, claimant]) },
];
const quota = {
  sql: /SELECT e.occurred_at .*e.post_id = \$1 AND e.event_type = 'claimSubmitted' AND i.sender_account_id = \$2 AND e.occurred_at > \$3 ORDER BY e.occurred_at DESC LIMIT 3/,
  check: args => assert.deepEqual(args, [postId, claimant, quotaCutoff]),
};
const readQuestions = { sql: /SELECT question_id .* ORDER BY position/, rows: questions };
const context = client => ({ client, at, accountId: claimant });

test('claimQuestions returns the current questions only for an eligible claimant', async () => {
  const db = scriptedDb(...eligible, quota, readQuestions);
  assert.deepEqual(await claimQuestions(context(db), postId), questions);
  db.assertDone();
});

test('claimQuestions rejects closed posts, active claims, exhausted quota and empty questions', async () => {
  const quotaReached = { ...quota, rows: Array.from({ length: 3 }, () => ({ occurred_at: at })) };
  for (const steps of [
    [{ ...eligible[0], rows: [{ status: 'closed' }] }],
    [eligible[0], { ...eligible[1], rows: [{}] }],
    [...eligible, quotaReached],
    [...eligible, quota, { ...readQuestions, rows: [] }],
  ]) {
    const db = scriptedDb(...steps);
    await assert.rejects(claimQuestions(context(db), postId), {
      status: 409, code: 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE',
    });
    db.assertDone();
  }
});

test('ineligible posts fail both reads and submissions before querying questions or writing', async () => {
  for (const operation of [claimQuestions, submitVerificationClaim]) {
    const hiddenOrMissing = scriptedDb({ ...eligible[0], rows: [] });
    await assert.rejects(operation(context(hiddenOrMissing), postId, { answers: [answer] }), { status: 404 });
    hiddenOrMissing.assertDone();

    const activeClaim = scriptedDb(eligible[0], { ...eligible[1], rows: [{}] });
    await assert.rejects(operation(context(activeClaim), postId, { answers: [answer] }), {
      status: 409, code: 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE',
    });
    activeClaim.assertDone();
  }
});

test('submitVerificationClaim validates count, rejects stale questions and enforces the rolling quota', async () => {
  const cases = [
    { answers: [], steps: [], error: { status: 400, code: 'INVALID_COUNT' } },
    { answers: [{ ...answer, questionId: 'old' }], steps: [readQuestions],
      error: { status: 422, code: 'CLAIM_QUESTIONS_CHANGED' } },
    { answers: [answer], steps: [readQuestions, { sql: /SELECT clock_timestamp/, rows: [{ at }] },
      { ...quota, rows: Array.from({ length: 3 }, () => ({ occurred_at: at })) }],
      error: { status: 429, code: 'CLAIM_ATTEMPT_LIMIT', retryAfter: 30 * 24 * 60 * 60 } },
  ];
  for (const { answers, steps, error } of cases) {
    const db = scriptedDb(...eligible, ...steps);
    await assert.rejects(submitVerificationClaim(context(db), postId, { answers }), error);
    db.assertDone();
  }
});

test('submitVerificationClaim rejects malformed bodies before reading questions or writing', async () => {
  for (const body of [null, { answers: [answer], extra: true }, { answers: answer },
    { answers: [...threeAnswers, answer] }, { answers: [{ ...answer, answer: '  ' }] },
    { answers: [{ ...answer, questionId: '' }] }, { answers: [{ ...answer, extra: true }] }]) {
    const db = scriptedDb(...eligible);
    await assert.rejects(submitVerificationClaim(context(db), postId, body), { status: 400 });
    db.assertDone();
  }
});

test('submitVerificationClaim rejects missing or duplicate IDs in a structurally valid request', async () => {
  const stored = { ...readQuestions, rows: threeQuestions };
  for (const [questionRows, answers] of [[stored, threeAnswers.slice(0, 2)],
    [stored, [answer, threeAnswers[1], answer]], [{ ...stored, rows: [] }, [answer]]]) {
    const db = scriptedDb(...eligible, questionRows);
    await assert.rejects(submitVerificationClaim(context(db), postId, { answers }), {
      status: 422, field: 'answers', code: 'CLAIM_QUESTIONS_CHANGED',
    });
    db.assertDone();
  }
});

test('claim quota excludes the exact cutoff and rounds Retry-After up using the database clock for writes', async () => {
  const readDb = scriptedDb(...eligible, { ...quota, rows: [{ occurred_at: at }, { occurred_at: at }] }, readQuestions);
  assert.deepEqual(await claimQuestions(context(readDb), postId), questions);
  readDb.assertDone();

  const oldestInWindow = new Date(+quotaCutoff + 1_001);
  const writeDb = scriptedDb(...eligible, readQuestions,
    { sql: /^SELECT clock_timestamp\(\) AS at$/, rows: [{ at }] },
    { ...quota, rows: [at, at, oldestInWindow].map(occurred_at => ({ occurred_at })) });
  const earlierSessionCheck = { ...context(writeDb), at: new Date(+at - 10_000) };
  await assert.rejects(submitVerificationClaim(earlierSessionCheck, postId, { answers: [answer] }), {
    status: 429, code: 'CLAIM_ATTEMPT_LIMIT', retryAfter: 2,
  });
  writeDb.assertDone();
});

test('submitVerificationClaim persists three answers and returns them in the stored question order', async () => {
  let claimId;
  const input = [threeAnswers[2], threeAnswers[0], threeAnswers[1]];
  const db = scriptedDb({ ...eligible[0], sql: /visibility = 'visible' FOR UPDATE$/ }, eligible[1],
    { ...readQuestions, rows: threeQuestions },
    { sql: /SELECT clock_timestamp/, rows: [{ at }] }, quota,
    { sql: /INSERT INTO public.post_interactions.*'pending', true/, check: ([id, post, account]) => {
      assert.match(id, /^[0-9a-f-]{36}$/);
      claimId = id;
      assert.deepEqual([post, account], [postId, claimant]);
    } },
    { sql: /INSERT INTO public.claim_submissions/, check: args => assert.deepEqual(args, [claimId, postId, at]) },
    ...input.map(({ questionId, answer }) => ({ sql: /INSERT INTO public.claim_verification_answers/,
      check: args => assert.deepEqual(args, [claimId, postId, questionId, answer]) })),
    { sql: /INSERT INTO public.post_interaction_events.*'claimSubmitted'/,
      check: args => assert.deepEqual(args.slice(1), [claimId, postId, at]) },
    { sql: /INSERT INTO public.activity_notification_outbox.*SELECT 'newClaim', \$1, author_account_id, \$3 FROM public.posts WHERE post_id = \$2$/,
      check: args => assert.deepEqual(args, [claimId, postId, at]) },
    { sql: /INSERT INTO public.push_events/, check: args => assert.deepEqual(args, [claimId, author, 'newClaim']) },
    { sql: /UPDATE public.posts .*first_claim_at IS NULL/, check: args => assert.deepEqual(args, [postId, at]) },
    { sql: /FROM public.claim_verification_answers.*ORDER BY q.position$/, rows: threeAnswers,
      check: args => assert.deepEqual(args, [claimId, postId]) },
  );
  const result = await submitVerificationClaim(context(db), postId, { answers: input });
  assert.deepEqual(result, { claimId, postId, status: 'pending', createdAt: at, updatedAt: at,
    answers: threeAnswers, conversationId: null });
  db.assertDone();
});

test('readVerificationClaim scopes reads to the sender or authorized finder', async () => {
  const invalid = scriptedDb();
  await assert.rejects(readVerificationClaim(context(invalid), '\0', 'claim-1'), { status: 400 });
  await assert.rejects(readVerificationClaim(context(invalid), postId, '\0'), { status: 400 });
  invalid.assertDone();

  const query = {
    sql: /WHERE c.claim_id = \$1 AND c.post_id = \$2 AND \(i.sender_account_id = \$3 OR \(p.author_account_id = \$3 AND i.author_readable\)\)/,
    check: args => assert.deepEqual(args, ['claim-1', postId, claimant]),
  };
  const missing = scriptedDb(query);
  await assert.rejects(readVerificationClaim(context(missing), postId, 'claim-1'), { status: 404 });
  missing.assertDone();

  const claim = { claimId: 'claim-1', postId, status: 'approved', createdAt: at, updatedAt: at, conversationId: 'chat-1' };
  const db = scriptedDb({ ...query, rows: [claim] }, { sql: /ORDER BY q.position/, rows: [answer] });
  assert.deepEqual(await readVerificationClaim(context(db), postId, claim.claimId),
    { ...claim, answers: [answer] });
  db.assertDone();
});

test('readVerificationClaim returns ordered answers and a null conversation for the author while pending', async () => {
  const author = 'post-author';
  const claim = { claimId: 'claim-1', postId, status: 'pending', createdAt: at, updatedAt: at, conversationId: null };
  const db = scriptedDb(
    { sql: /LEFT JOIN public.claim_conversations chat ON chat.claim_id = c.claim_id AND i.status = 'approved' WHERE c.claim_id = \$1 AND c.post_id = \$2 AND \(i.sender_account_id = \$3 OR \(p.author_account_id = \$3 AND i.author_readable\)\)$/,
      rows: [claim], check: args => assert.deepEqual(args, [claim.claimId, postId, author]) },
    { sql: /WHERE a.claim_id = \$1 AND a.post_id = \$2 ORDER BY q.position$/,
      rows: threeAnswers, check: args => assert.deepEqual(args, [claim.claimId, postId]) },
  );
  assert.deepEqual(await readVerificationClaim({ ...context(db), accountId: author }, postId, claim.claimId),
    { ...claim, answers: threeAnswers });
  db.assertDone();
});

test('listMyClaims returns sent claims and binds the cursor to the account and role', async () => {
  const secret = 'test-cursor-secret';
  const cursorAt = '2026-12-04T03:00:00.000123Z';
  const latest = { claimId: 'claim-2', postId, status: 'pending', createdAt: at, updatedAt: at, role: 'sent' };
  const older = { ...latest, claimId: 'claim-1', status: 'rejected' };
  const sql = /i.sender_account_id = \$1 AND \(\$2::text IS NULL OR \$2 = 'sent'\).*ORDER BY c.created_at DESC, c.claim_id DESC/;
  const query = { role: 'sent', limit: '1' };
  const row = claim => ({ ...claim, cursorAt });
  const db = scriptedDb(
    { sql, rows: [row(latest), row(older)], check: args => assert.deepEqual(args, [claimant, 'sent', undefined, undefined, 2]) },
    { sql, rows: [row(older)], check: args => assert.deepEqual(args, [claimant, 'sent', cursorAt, latest.claimId, 2]) },
    { sql, check: args => assert.deepEqual(args, [claimant, 'sent', undefined, undefined, 21]) },
  );
  const first = await listMyClaims(context(db), query, secret);
  assert.deepEqual(first.items, [latest]);
  assert.equal(typeof first.nextCursor, 'string');
  const next = { ...query, cursor: first.nextCursor };
  await assert.rejects(listMyClaims({ ...context(db), accountId: 'other-member' }, next, secret), { status: 400 });
  await assert.rejects(listMyClaims(context(db), { ...next, role: 'received' }, secret), { status: 400 });
  assert.deepEqual(await listMyClaims(context(db), next, secret), { items: [older], nextCursor: null });
  assert.deepEqual(await listMyClaims(context(db), { role: 'sent' }, secret), { items: [], nextCursor: null });
  db.assertDone();
});

test('UC-15 routes address missing or forbidden sessions with private problem responses', async t => {
  const token = 'a'.repeat(43);
  const identity = { async withSession(value, write) {
    assert.equal(typeof write, 'boolean');
    return { status: value === token ? 'forbidden' : 'invalidSession' };
  } };
  const app = Fastify();
  t.after(() => app.close());
  await app.register(scope => registerVerificationRoutes(scope, identity));
  await app.register(scope => registerClaimConversationRoutes(scope, identity, 'test-cursor-secret'));
  const base = `/api/v1/posts/${postId}`;
  for (const request of [
    { url: `${base}/claim-questions` }, { url: `${base}/claims`, method: 'POST', payload: { answers: [answer] } },
    { url: `${base}/claims/claim-1` }, { url: '/api/v1/me/claims?role=sent' },
  ]) {
    for (const [headers, status] of [[{}, 401], [{ authorization: `Bearer ${token}` }, 403]]) {
      const response = await app.inject({ ...request, headers });
      assert.equal(response.statusCode, status);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.match(response.headers['content-type'], /^application\/problem\+json/);
      assert.equal(response.json().status, status);
    }
  }
});

test('claim submission route publishes a receipt location after the claim is saved', async t => {
  let id;
  const db = scriptedDb(...eligible, readQuestions, { sql: /SELECT clock_timestamp/, rows: [{ at }] }, quota,
    { sql: /INSERT INTO public.post_interactions/, check: ([value]) => { id = value; } },
    { sql: /INSERT INTO public.claim_submissions/ }, { sql: /INSERT INTO public.claim_verification_answers/ },
    { sql: /INSERT INTO public.post_interaction_events/ }, { sql: /INSERT INTO public.activity_notification_outbox/ },
    { sql: /INSERT INTO public.push_events/ },
    { sql: /UPDATE public.posts .*first_claim_at IS NULL/ },
    { sql: /FROM public.claim_verification_answers/, rows: [answer] });
  const app = Fastify();
  t.after(() => app.close());
  const token = 'a'.repeat(43);
  await registerVerificationRoutes(app, { async withSession(value, write, operation) {
    assert.deepEqual([value, write], [token, true]);
    return { status: 'allowed', value: await operation(db, { account_id: claimant }, { expires_at: at }, at) };
  } });
  const url = '/api/v1/posts/' + postId + '/claims';
  const response = await app.inject({ method: 'POST', url,
    headers: { authorization: 'Bearer ' + token }, payload: { answers: [answer] } });
  assert.equal(response.statusCode, 201, response.body);
  assert.equal(response.headers.location, url + '/' + id);
  assert.equal(response.json().status, 'pending');
  db.assertDone();
});
