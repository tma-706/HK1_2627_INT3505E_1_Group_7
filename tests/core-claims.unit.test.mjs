import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import { registerVerificationRoutes } from '../apps/core/dist/modules/posts/verification-routes.js';
import {
  claimQuestions, readVerificationClaim, submitVerificationClaim,
} from '../apps/core/dist/modules/claims/verification-claims.js';
import { scriptedDb } from './support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const postId = 'found-post';
const claimant = 'member-1';
const questions = [{ questionId: 'q1', text: 'Mặt sau có dấu gì?' }];
const answer = { questionId: 'q1', answer: 'Có một vết xước' };
const eligible = [
  { sql: /SELECT .* FROM public.posts .*visibility = 'visible'/, rows: [{ status: 'open' }],
    check: args => assert.deepEqual(args, [postId, claimant]) },
  { sql: /SELECT 1 FROM public.post_interactions/, rows: [] },
];
const quota = { sql: /SELECT e.occurred_at/, rows: [] };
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

test('submitVerificationClaim persists a pending claim, answers, event and first claim marker', async () => {
  let claimId;
  const db = scriptedDb(...eligible, readQuestions,
    { sql: /SELECT clock_timestamp/, rows: [{ at }] }, quota,
    { sql: /INSERT INTO public.post_interactions.*'pending', true/, check: ([id, post, account]) => {
      assert.match(id, /^[0-9a-f-]{36}$/);
      claimId = id;
      assert.deepEqual([post, account], [postId, claimant]);
    } },
    { sql: /INSERT INTO public.claim_submissions/, check: args => assert.deepEqual(args, [claimId, postId, at]) },
    { sql: /INSERT INTO public.claim_verification_answers/,
      check: args => assert.deepEqual(args, [claimId, postId, answer.questionId, answer.answer]) },
    { sql: /INSERT INTO public.post_interaction_events.*'claimSubmitted'/,
      check: args => assert.deepEqual(args.slice(1), [claimId, postId, at]) },
    { sql: /INSERT INTO public.activity_notification_outbox.*'newClaim'/,
      check: args => assert.deepEqual(args, [claimId, postId, at]) },
    { sql: /UPDATE public.posts .*first_claim_at IS NULL/, check: args => assert.deepEqual(args, [postId, at]) },
    { sql: /FROM public.claim_verification_answers/, rows: [answer] },
  );
  const result = await submitVerificationClaim(context(db), postId, { answers: [answer] });
  assert.deepEqual(result, { claimId, postId, status: 'pending', createdAt: at, updatedAt: at,
    answers: [answer], conversationId: null });
  db.assertDone();
});

test('readVerificationClaim scopes reads to the sender or authorized finder', async () => {
  const query = {
    sql: /i.sender_account_id = \$3 OR \(p.author_account_id = \$3 AND i.author_readable\)/,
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

test('claim submission route publishes a receipt location after the claim is saved', async t => {
  let id;
  const db = scriptedDb(...eligible, readQuestions, { sql: /SELECT clock_timestamp/, rows: [{ at }] }, quota,
    { sql: /INSERT INTO public.post_interactions/, check: ([value]) => { id = value; } },
    { sql: /INSERT INTO public.claim_submissions/ }, { sql: /INSERT INTO public.claim_verification_answers/ },
    { sql: /INSERT INTO public.post_interaction_events/ }, { sql: /INSERT INTO public.activity_notification_outbox/ },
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
