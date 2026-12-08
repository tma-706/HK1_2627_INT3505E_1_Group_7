import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerClaimConversationRoutes } from '../../../apps/core/dist/modules/claims/claim-conversation-routes.js';
import { decideClaim, listMyClaims, listPostClaims } from '../../../apps/core/dist/modules/claims/claim-decisions.js';
import { decideFinderResponse } from '../../../apps/core/dist/modules/claims/finder-response-decisions.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00.123Z');
const accountId = 'post-author';
const foundId = 'found-post';
const lostId = 'lost-post';
const claimId = 'claim-1';
const responseId = 'response-1';
const secret = 'test-cursor-secret';
const context = client => ({ client, accountId, at });
const clock = { sql: /^SELECT clock_timestamp\(\)::timestamptz\(3\) AS at$/, rows: [{ at }] };
const lockFound = {
  sql: /FROM public.posts WHERE post_id = \$1 AND type = 'found' AND author_account_id = \$2 FOR UPDATE$/,
  rows: [{ status: 'open' }], check: args => assert.deepEqual(args, [foundId, accountId]),
};
const pendingClaim = {
  sql: /SELECT i.status, EXISTS .*i.author_readable$/,
  rows: [{ status: 'pending', has_approval: false }], check: args => assert.deepEqual(args, [foundId, claimId]),
};
const writeClaimDecision = {
  sql: /^WITH decided AS .*SET status = CASE WHEN interaction_id = \$2 THEN \$3 ELSE 'superseded' END WHERE interaction_kind = 'claim' AND post_id = \$1 AND status = 'pending' AND \(interaction_id = \$2 OR \$4::boolean\) RETURNING interaction_id, sender_account_id.*'claimReviewed', \$5 FROM decided.*'claimDecision', interaction_id, sender_account_id, \$5 FROM decided$/,
};
const lockLost = {
  sql: /FROM public.posts WHERE post_id = \$1 AND type = 'lost' AND author_account_id = \$2 FOR UPDATE$/,
  rows: [{ status: 'open' }], check: args => assert.deepEqual(args, [lostId, accountId]),
};
const responseLookup = {
  sql: /FROM public.finder_response_details .*c.response_id = r.response_id AND i.status = 'accepted'/,
  rows: [{ responseId, postId: lostId, status: 'pending', conversationId: null }],
  check: args => assert.deepEqual(args, [lostId, responseId, accountId]),
};
const acceptedResponse = {
  sql: /^SELECT 1 FROM public.post_interactions WHERE post_id = \$1 AND status = 'accepted'$/,
  check: args => assert.deepEqual(args, [lostId]),
};

test('UC-16 and UC-18 HTTP scope claim lists and translate stale decisions', async t => {
  const pendingStatus = { ...pendingClaim, rows: [{ status: 'approved', has_approval: true }] };
  const db = scriptedDb(
    { ...lockFound, sql: /type = 'found' AND author_account_id = \$2 FOR SHARE$/ },
    { sql: /WHERE c.post_id = \$1 AND i.author_readable.*ORDER BY c.created_at DESC/,
      check: args => assert.deepEqual(args, [foundId, undefined, undefined, 2]) },
    { sql: /CASE WHEN i.sender_account_id = \$1 THEN 'sent' ELSE 'received' END/,
      check: args => assert.deepEqual(args, [accountId, 'received', undefined, undefined, 2]) },
    lockFound, pendingStatus,
    responseLookup,
    lockLost, responseLookup, { ...acceptedResponse, rowCount: 1 },
  );
  const modes = [];
  const token = 'a'.repeat(43);
  const app = Fastify();
  t.after(() => app.close());
  app.register(scope => registerClaimConversationRoutes(scope, {
    async withSession(actualToken, write, run) {
      assert.equal(actualToken, token);
      modes.push(write);
      return { status: 'allowed', value: await run(db, { account_id: accountId }, { expires_at: at }, at) };
    },
  }, secret));
  const inject = (url, payload) => app.inject({
    method: payload ? 'POST' : 'GET', url, payload, headers: { authorization: 'Bearer ' + token },
  });
  const found = '/api/v1/posts/' + foundId + '/claims';
  const lost = '/api/v1/posts/' + lostId + '/finder-responses/' + responseId;
  for (const url of [found + '?limit=1', '/api/v1/me/claims?role=received&limit=1']) {
    const result = await inject(url);
    assert.equal(result.statusCode, 200, result.body);
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.deepEqual(result.json(), { items: [], nextCursor: null });
  }
  const foundConflict = await inject(found + '/' + claimId + '/decisions', { decision: 'approve' });
  assert.equal(foundConflict.statusCode, 409, foundConflict.body);
  assert.equal(foundConflict.json().code, 'CLAIM_DECISION_CONFLICT');
  const response = await inject(lost);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), { ...responseLookup.rows[0], photos: [] });
  const lostConflict = await inject(lost + '/decisions', { decision: 'accept' });
  assert.equal(lostConflict.statusCode, 409, lostConflict.body);
  assert.equal(lostConflict.json().code, 'FINDER_RESPONSE_DECISION_CONFLICT');
  assert.deepEqual(modes, [false, false, true, false, true]);
  db.assertDone();
});

test('decideClaim opens a conversation only on approval and queues the decision event', async () => {
  for (const [decision, status] of [['approve', 'approved'], ['reject', 'rejected']]) {
    const approved = decision === 'approve';
    const receipt = { claimId, postId: foundId, status, conversationId: null };
    const answers = [{ questionId: 'q1', answer: 'Có vết xước' }];
    const createConversation = {
      sql: /^INSERT INTO public.claim_conversations \(conversation_id, claim_id, post_id, updated_at\)/,
      check: ([id, ...args]) => {
        assert.match(id, /^[0-9a-f-]{36}$/);
        receipt.conversationId = id;
        assert.deepEqual(args, [claimId, foundId, at]);
      },
    };
    const db = scriptedDb(lockFound, pendingClaim, clock,
      { ...writeClaimDecision,
        check: args => assert.deepEqual(args, [foundId, claimId, status, approved, at]) },
      ...(approved ? [createConversation] : []),
      { sql: /chat.claim_id = c.claim_id AND i.status = 'approved'/, rows: [receipt],
        check: args => assert.deepEqual(args, [claimId, foundId, accountId]) },
      { sql: /FROM public.claim_verification_answers/, rows: answers,
        check: args => assert.deepEqual(args, [claimId, foundId]) },
    );
    assert.deepEqual(await decideClaim(context(db), foundId, claimId, { decision }), { ...receipt, answers });
    db.assertDone();
  }
});

test('decideClaim rejects invalid input, invisible claims and conflicts before any writes', async () => {
  const noQueries = scriptedDb();
  await assert.rejects(decideClaim(context(noQueries), foundId, '', { decision: 'approve' }), { status: 400 });
  await assert.rejects(decideClaim(context(noQueries), foundId, claimId, { decision: 'accept' }), { status: 400 });
  noQueries.assertDone();

  const missing = scriptedDb(lockFound, { ...pendingClaim, rows: [] });
  await assert.rejects(decideClaim(context(missing), foundId, claimId, { decision: 'approve' }), { status: 404 });
  missing.assertDone();

  for (const steps of [
    [{ ...lockFound, rows: [{ status: 'closed' }] }, pendingClaim],
    [lockFound, { ...pendingClaim, rows: [{ status: 'rejected', has_approval: false }] }],
    [lockFound, { ...pendingClaim, rows: [{ status: 'pending', has_approval: true }] }],
  ]) {
    const db = scriptedDb(...steps);
    await assert.rejects(decideClaim(context(db), foundId, claimId, { decision: 'approve' }),
      { status: 409, code: 'CLAIM_DECISION_CONFLICT' });
    db.assertDone();
  }
});

test('decideClaim stops at the author lock when called by the claimant', async () => {
  const claimant = 'claimant';
  const db = scriptedDb({ ...lockFound, rows: [], check: args => assert.deepEqual(args, [foundId, claimant]) });
  await assert.rejects(decideClaim({ ...context(db), accountId: claimant }, foundId, claimId, { decision: 'approve' }),
    { status: 404 });
  db.assertDone();
});

test('decideClaim surfaces a failed write before creating a conversation or reading a receipt', async () => {
  const error = new Error('decision write failed');
  const db = scriptedDb(lockFound, pendingClaim, clock, {
    ...writeClaimDecision, error,
    check: args => assert.deepEqual(args, [foundId, claimId, 'approved', true, at]),
  });
  await assert.rejects(decideClaim(context(db), foundId, claimId, { decision: 'approve' }), actual => actual === error);
  db.assertDone();
});

test('decideFinderResponse opens a conversation only on acceptance and queues the decision event', async () => {
  for (const [decision, status] of [['accept', 'accepted'], ['decline', 'declined']]) {
    const accepted = decision === 'accept';
    const receipt = { responseId, postId: lostId, status, conversationId: null };
    const createConversation = {
      sql: /^INSERT INTO public.claim_conversations \(conversation_id, response_id, post_id, updated_at\)/,
      check: ([id, ...args]) => {
        assert.match(id, /^[0-9a-f-]{36}$/);
        receipt.conversationId = id;
        assert.deepEqual(args, [responseId, lostId, at]);
      },
    };
    const db = scriptedDb(lockLost, responseLookup, acceptedResponse, clock,
      { sql: /^WITH decided AS .*'superseded'.*'responseReviewed'.*UPDATE public.finder_response_details.*'finderResponseDecision'/,
        check: args => assert.deepEqual(args, [lostId, responseId, status, accepted, at]) },
      ...(accepted ? [createConversation] : []),
      { ...responseLookup, rows: [receipt] },
    );
    assert.deepEqual(await decideFinderResponse(context(db), lostId, responseId, { decision }), { ...receipt, photos: [] });
    db.assertDone();
  }
});

test('decideFinderResponse rejects invalid input, inaccessible resources and conflicts before any writes', async () => {
  const noQueries = scriptedDb();
  await assert.rejects(decideFinderResponse(context(noQueries), lostId, responseId, { decision: 'approve' }), { status: 400 });
  await assert.rejects(decideFinderResponse(context(noQueries), lostId, '\0', { decision: 'accept' }), { status: 400 });
  noQueries.assertDone();

  for (const steps of [[{ ...lockLost, rows: [] }], [lockLost, { ...responseLookup, rows: [] }]]) {
    const db = scriptedDb(...steps);
    await assert.rejects(decideFinderResponse(context(db), lostId, responseId, { decision: 'accept' }), { status: 404 });
    db.assertDone();
  }

  for (const steps of [
    [{ ...lockLost, rows: [{ status: 'closed' }] }, responseLookup, acceptedResponse],
    [lockLost, { ...responseLookup, rows: [{ status: 'declined' }] }, acceptedResponse],
    [lockLost, responseLookup, { ...acceptedResponse, rowCount: 1 }],
  ]) {
    const db = scriptedDb(...steps);
    await assert.rejects(decideFinderResponse(context(db), lostId, responseId, { decision: 'accept' }),
      { status: 409, code: 'FINDER_RESPONSE_DECISION_CONFLICT' });
    db.assertDone();
  }
});

test('claim lists validate scope and paginate without exposing the internal sort key', async () => {
  const cursorAt = '2026-12-04T03:00:00.123456Z';
  const summary = { claimId, postId: foundId, status: 'approved', createdAt: at, updatedAt: at };
  const older = { ...summary, claimId: 'claim-0' };
  const rows = [summary, older].map(row => ({ ...row, cursorAt }));
  const authorRead = { ...lockFound, sql: /type = 'found' AND author_account_id = \$2 FOR SHARE$/ };
  const postClaimsSql = /WHERE c.post_id = \$1 AND i.author_readable.*ORDER BY c.created_at DESC, c.claim_id DESC/;
  const myClaimsSql = /CASE WHEN i.sender_account_id = \$1 THEN 'sent' ELSE 'received' END.*p.author_account_id = \$1 AND i.author_readable/;
  const query = { limit: '1' };
  const db = scriptedDb(
    authorRead, authorRead,
    { sql: postClaimsSql, rows, check: args => assert.deepEqual(args, [foundId, undefined, undefined, 2]) },
    authorRead,
    { sql: postClaimsSql, rows: [rows[1]], check: args => assert.deepEqual(args, [foundId, cursorAt, claimId, 2]) },
    { sql: myClaimsSql, rows: rows.map(row => ({ ...row, role: 'received' })),
      check: args => assert.deepEqual(args, [accountId, 'received', undefined, undefined, 2]) },
  );
  await assert.rejects(listPostClaims(context(db), foundId, { limit: '0' }, secret), { status: 400 });
  const first = await listPostClaims(context(db), foundId, query, secret);
  assert.deepEqual(first.items, [summary]);
  assert.ok(first.nextCursor);
  const next = { ...query, cursor: first.nextCursor };
  assert.deepEqual(await listPostClaims(context(db), foundId, next, secret), { items: [older], nextCursor: null });

  await assert.rejects(listMyClaims(context(db), { role: 'other' }, secret), { status: 400 });
  await assert.rejects(listMyClaims(context(db), next, secret), { status: 400 });
  const mine = await listMyClaims(context(db), { ...query, role: 'received' }, secret);
  assert.deepEqual(mine.items, [{ ...summary, role: 'received' }]);
  assert.ok(mine.nextCursor);
  db.assertDone();
});

test('listPostClaims accepts an empty closed-post history and rejects a cursor issued for another post', async () => {
  const otherPostId = 'another-found-post';
  const authorRead = {
    sql: /type = 'found' AND author_account_id = \$2 FOR SHARE$/,
    rows: [{ status: 'closed' }],
  };
  const summary = { claimId, postId: foundId, status: 'rejected', createdAt: at, updatedAt: at };
  const cursorAt = '2026-12-04T03:00:00.123000Z';
  const rows = [{ ...summary, cursorAt }, { ...summary, claimId: 'claim-0', cursorAt }];
  const sql = /WHERE c.post_id = \$1 AND i.author_readable.*ORDER BY c.created_at DESC, c.claim_id DESC/;
  const db = scriptedDb(
    { ...authorRead, check: args => assert.deepEqual(args, [foundId, accountId]) },
    { sql, rows, check: args => assert.deepEqual(args, [foundId, undefined, undefined, 2]) },
    { ...authorRead, check: args => assert.deepEqual(args, [otherPostId, accountId]) },
    { ...authorRead, check: args => assert.deepEqual(args, [otherPostId, accountId]) },
    { sql, check: args => assert.deepEqual(args, [otherPostId, undefined, undefined, 21]) },
  );
  const first = await listPostClaims(context(db), foundId, { limit: '1' }, secret);
  assert.deepEqual(first.items, [summary]);
  assert.ok(first.nextCursor);
  await assert.rejects(listPostClaims(context(db), otherPostId, { limit: '1', cursor: first.nextCursor }, secret),
    { status: 400 });
  assert.deepEqual(await listPostClaims(context(db), otherPostId, {}, secret), { items: [], nextCursor: null });
  db.assertDone();
});

test('listMyClaims without a role filter returns sent and received summaries for the same account', async () => {
  const sent = { claimId, postId: foundId, status: 'approved', createdAt: at, updatedAt: at, role: 'sent' };
  const received = { ...sent, claimId: 'claim-0', postId: 'another-found-post', status: 'superseded', role: 'received' };
  const cursorAt = '2026-12-04T03:00:00.123000Z';
  const db = scriptedDb({
    sql: /i.sender_account_id = \$1 AND \(\$2::text IS NULL OR \$2 = 'sent'\)\) OR \(p.author_account_id = \$1 AND i.author_readable AND \(\$2::text IS NULL OR \$2 = 'received'\)\)/,
    rows: [sent, received].map(row => ({ ...row, cursorAt })),
    check: args => assert.deepEqual(args, [accountId, undefined, undefined, undefined, 21]),
  });
  assert.deepEqual(await listMyClaims(context(db), {}, secret), { items: [sent, received], nextCursor: null });
  db.assertDone();
});
