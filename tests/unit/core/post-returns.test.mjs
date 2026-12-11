import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerPostReturns } from '../../../apps/core/dist/modules/posts/post-return-routes.js';
import {
  changeReturn, closePost, getReturnRequest, listReturnReviews, reopenPost, reportReturn, returnActions,
} from '../../../apps/core/dist/modules/posts/post-returns.js';
import {
  deliverClaimNotifications, deliverMessageNotifications, deliverReturnReminders, listMyNotifications,
} from '../../../apps/core/dist/modules/conversations/message-notifications.js';
import { getMyReportReceipt } from '../../../apps/core/dist/modules/conversations/message-reports.js';
import { cursorCodec } from '../../../apps/core/dist/modules/pagination.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const postId = 'post-1';
const requestId = 'return-1';
const author = 'author-1';
const partner = 'partner-1';
const outsider = 'outsider-1';
const secret = 'test-cursor-secret';
const startedAt = new Date('2026-12-07T03:00:00Z');
const dueAt = new Date('2026-12-10T03:00:00Z');
const reviewAt = new Date('2026-12-14T03:00:00Z');
const beforeDue = new Date(+dueAt - 1);
const receipt = { reportId: 'report-1', createdAt: beforeDue };
const pending = {
  request_id: requestId, post_id: postId, interaction_id: 'interaction-1',
  initiator_id: author, counterpart_id: partner, started_at: startedAt, status: 'pending',
  initiator_consent: null, counterpart_consent: null,
};
const context = (client, accountId = author) => ({ client, accountId });
const step = (sql, args, rows = []) => ({ sql, rows, check: actual => assert.deepEqual(actual, args) });

function lockedPost(status, visibility = 'visible', authorId = author) {
  const rows = status === null ? [] : [{ author_account_id: authorId, status, visibility, lifecycle_changed_at: startedAt }];
  return step(/FROM public.posts WHERE post_id = \$1 FOR UPDATE$/, [postId], rows);
}

function lookup(viewer, rows = [pending]) {
  return step(/WHERE post_id = \$1 AND request_id = \$2 AND \$3 IN \(initiator_id, counterpart_id\)$/,
    [postId, requestId, viewer], rows);
}

const clock = at => step(/^SELECT clock_timestamp\(\) AS at$/, [], [{ at }]);
const participantPost = (id, viewer, report, type = 'found') => step(
  /LEFT JOIN public.return_dispute_reports d ON d.request_id = \$1 AND d.reporter_id = \$2 WHERE p.post_id = \$3$/,
  [id, viewer, postId],
  [{ type, author_account_id: author, report_id: report?.reportId ?? null, created_at: report?.createdAt ?? null }],
);
const postView = (status, updatedAt) => ({ postId, status, visibility: 'visible', updatedAt });
const savePost = (status, at) => step(/^UPDATE public.posts SET status = \$2, lifecycle_changed_at = \$3/,
  [postId, status, at], [postView(status, at)]);

function summary(row = pending) {
  return {
    requestId: row.request_id, postId, interactionId: row.interaction_id, status: row.status,
    startedAt, confirmationDueAt: dueAt, needsReviewAt: reviewAt, counterpartConfirmed: row.status === 'confirmed',
  };
}

function returnApi(t, db, viewer, expectedModes) {
  const token = 'a'.repeat(43);
  const modes = [];
  const app = Fastify();
  t.after(() => app.close());
  t.after(() => {
    assert.deepEqual(modes, expectedModes);
    db.assertDone();
  });
  app.register(scope => registerPostReturns(scope, {
    async withSession(actualToken, write, run) {
      assert.equal(actualToken, token);
      modes.push(write);
      return { status: 'allowed', value: await run(db, { account_id: viewer }, { expires_at: reviewAt }, dueAt) };
    },
  }, secret));
  return options => app.inject({ ...options, headers: { authorization: 'Bearer ' + token } });
}

test('UC-10 HTTP keeps cancellation false distinct from confirmation and enforces its deadline', async t => {
  const pendingStatus = 'pendingReturnConfirmation';
  const db = scriptedDb(
    lookup(partner), clock(dueAt), participantPost(requestId, partner),
    lookup(partner), lockedPost(pendingStatus), lookup(partner), clock(dueAt),
    lookup(partner), lockedPost(pendingStatus), lookup(partner), clock(dueAt),
    step(/^UPDATE public.post_returns SET initiator_consent/, [requestId, null, false, 'pending', null]),
    lookup(partner),
    { sql: /^INSERT INTO public.return_dispute_reports/, rows: [receipt],
      check: ([, ...args]) => assert.deepEqual(args, [requestId, partner, 'Thông tin chưa khớp']) },
  );
  const inject = returnApi(t, db, partner, [false, true, true, true, true]);
  const post = '/api/v1/posts/' + postId;
  const request = post + '/return-requests/' + requestId;
  const read = await inject({ url: request });
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.headers['cache-control'], 'no-store');
  assert.equal(read.json().viewerRole, 'counterpart');
  assert.equal(read.json().viewerItemRole, 'owner');
  assert.equal(read.json().canConfirm, false);

  const confirm = await inject({ method: 'POST', url: post + '/return-confirmations', payload: { requestId } });
  assert.equal(confirm.statusCode, 409, confirm.body);
  assert.equal(confirm.json().code, 'RETURN_CONFIRMATION_CONFLICT');
  const cancel = agreed => inject({ method: 'PUT', url: request + '/my-cancellation', payload: { agreed } });
  assert.equal((await cancel('false')).statusCode, 400);
  const withdrawn = await cancel(false);
  assert.equal(withdrawn.statusCode, 200, withdrawn.body);
  assert.equal(withdrawn.json().status, pendingStatus);
  assert.equal(withdrawn.json().activeReturnRequestId, requestId);

  const report = await inject({ method: 'POST', url: post + '/reports',
    payload: { reason: 'other', returnRequestId: requestId, note: 'Thông tin chưa khớp' } });
  assert.equal(report.statusCode, 201, report.body);
  assert.equal(report.headers.location, '/api/v1/me/reports/' + receipt.reportId);
  assert.deepEqual(report.json(), { reportId: receipt.reportId, createdAt: beforeDue.toISOString() });
});

test('UC-10 HTTP closes and reopens an author post and rejects a member from the review queue', async t => {
  const db = scriptedDb(
    lockedPost('open'), clock(startedAt), savePost('closed', startedAt),
    lockedPost('closed'),
    step(/FROM public.posts p WHERE p.post_id = \$1$/, [postId, author], [{ canReopen: true }]),
    clock(beforeDue), savePost('open', beforeDue),
    step(/FROM public.return_review_readers/, [author]),
  );
  const inject = returnApi(t, db, author, [true, true, false]);
  const post = '/api/v1/posts/' + postId;
  const closed = await inject({ method: 'POST', url: post + '/closures', payload: { reason: 'resolvedElsewhere' } });
  assert.equal(closed.statusCode, 200, closed.body);
  assert.deepEqual(closed.json(), postView('closed', startedAt.toISOString()));
  const reopened = await inject({ method: 'POST', url: post + '/reopenings' });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.deepEqual(reopened.json(), {
    ...postView('open', beforeDue.toISOString()), activeReturnRequestId: null, canReopen: false,
  });
  const queue = await inject({ url: '/api/v1/admin/return-reviews' });
  assert.equal(queue.statusCode, 403, queue.body);
  assert.equal(queue.json().code, 'FORBIDDEN');
});

test('the posts reporting route validates public reports and preserves the unavailable workflow response', async t => {
  const lookupPublic = /WHERE post_id = \$1 AND type = 'found' AND status = 'open' AND visibility = 'visible'/;
  const db = scriptedDb(
    step(lookupPublic, [postId], [{ '?column?': 1 }]),
    step(lookupPublic, ['other-post']),
  );
  const inject = returnApi(t, db, partner, [true, true, true, true]);
  const report = (id, payload) => inject({ method: 'POST', url: '/api/v1/posts/' + id + '/reports', payload });
  const invalid = await report(postId, { reason: 'invalid' });
  assert.equal(invalid.statusCode, 400, invalid.body);
  const invalidNote = await report(postId, { reason: 'spam', note: '' });
  assert.equal(invalidNote.statusCode, 400, invalidNote.body);
  const unavailable = await report(postId, { reason: 'spam', note: 'Bài đăng lặp' });
  assert.equal(unavailable.statusCode, 503, unavailable.body);
  assert.equal(unavailable.json().code, 'SERVICE_UNAVAILABLE');
  assert.equal(unavailable.headers.location, undefined);
  const missing = await report('other-post', { reason: 'spam' });
  assert.equal(missing.statusCode, 404, missing.body);
  assert.equal(missing.json().code, 'RESOURCE_NOT_FOUND');
});

test('closePost allows the author to close an open post with each ordinary reason', async () => {
  for (const reason of ['resolvedElsewhere', 'postedByMistake', 'noLongerNeeded']) {
    const db = scriptedDb(lockedPost('open'), clock(startedAt), savePost('closed', startedAt));
    assert.deepEqual(await closePost(context(db), postId, { reason }), postView('closed', startedAt));
    db.assertDone();
  }
});

test('closePost rejects invalid reasons, missing or inaccessible posts, and ordinary close on a non-open post', async () => {
  const cases = [
    ['unexpected', author, 400, []],
    ['postedByMistake', author, 404, [lockedPost(null)]],
    ['postedByMistake', partner, 404, [lockedPost('open'), clock(startedAt)]],
    ['postedByMistake', author, 409, [lockedPost('returned'), clock(startedAt)]],
  ];
  for (const [reason, viewer, status, steps] of cases) {
    const db = scriptedDb(...steps);
    await assert.rejects(closePost(context(db, viewer), postId, { reason }), { status });
    db.assertDone();
  }
});

const acceptedInteraction = kind => ({
  interaction_kind: kind, interaction_id: pending.interaction_id, sender_account_id: partner,
});
const interactionQuery = rows => step(/FROM public.post_interactions WHERE post_id = \$1 AND status IN \('approved', 'accepted'\)$/,
  [postId], rows);

test('closePost starts a return for either participant in a Found claim or Lost finder response', async () => {
  for (const kind of ['claim', 'response']) {
    for (const [initiator, counterpart] of [[author, partner], [partner, author]]) {
      const row = { ...pending, initiator_id: initiator, counterpart_id: counterpart };
      const type = kind === 'claim' ? 'found' : 'lost';
      const viewerItemRole = (type === 'found') === (initiator === author) ? 'finder' : 'owner';
      const postRead = participantPost(requestId, initiator, undefined, type);
      const db = scriptedDb(
        lockedPost('open'), clock(startedAt), interactionQuery([acceptedInteraction(kind)]),
        { sql: /^INSERT INTO public.post_returns .*VALUES .*'pending'\) RETURNING \*$/, rows: [row],
          check: ([id, ...args]) => {
            assert.match(id, /^[0-9a-f-]{36}$/);
            row.request_id = id;
            assert.deepEqual(args, [postId, kind, pending.interaction_id, initiator, counterpart, startedAt]);
          } },
        savePost('pendingReturnConfirmation', startedAt), clock(startedAt),
        { ...postRead, check: args => assert.deepEqual(args, [row.request_id, initiator, postId]) },
      );
      assert.deepEqual(await closePost(context(db, initiator), postId, { reason: 'returnedViaApp' }), {
        ...postView('pendingReturnConfirmation', startedAt),
        returnRequest: {
          ...summary(row), viewerRole: 'initiator', viewerItemRole, myCancellationConsent: null, otherCancellationConsent: null,
          myDisputeReceipt: null, canConfirm: false, confirmationExpired: false, needsReview: false,
        },
      });
      db.assertDone();
    }
  }
});

test('closePost rejects starts without an authorized, eligible pair on an open post', async () => {
  const accepted = [acceptedInteraction('claim')];
  const cases = [
    [outsider, 404, lockedPost('open'), accepted],
    [author, 409, lockedPost('open'), []],
    [partner, 409, lockedPost('open', 'visible', null), accepted],
    [author, 409, lockedPost('closed'), accepted],
    [author, 409, lockedPost('open'), [{ ...accepted[0], sender_account_id: author }]],
  ];
  for (const [viewer, status, lock, interactions] of cases) {
    const db = scriptedDb(lock, clock(startedAt), interactionQuery(interactions));
    await assert.rejects(closePost(context(db, viewer), postId, { reason: 'returnedViaApp' }), { status });
    db.assertDone();
  }
});

test('getReturnRequest scopes the lookup and projects role, consent, receipt and deadlines', async () => {
  const row = { ...pending, initiator_consent: true, counterpart_consent: false };
  const confirmed = { ...row, status: 'confirmed' };
  const cases = [
    [author, row, beforeDue, [receipt], 'initiator', true, false, false, false, false],
    [partner, row, beforeDue, [], 'counterpart', false, true, true, false, false],
    [partner, row, dueAt, [], 'counterpart', false, true, false, true, false],
    [partner, row, reviewAt, [], 'counterpart', false, true, false, true, true],
    [partner, confirmed, reviewAt, [], 'counterpart', false, true, false, true, false],
  ];
  for (const [viewer, request, at, receipts, viewerRole, myConsent, otherConsent, canConfirm, expired, needsReview] of cases) {
    const db = scriptedDb(lookup(viewer, [request]), clock(at), participantPost(requestId, viewer, receipts[0]));
    assert.deepEqual(await getReturnRequest(context(db, viewer), postId, requestId), {
      ...summary(request), viewerRole, viewerItemRole: viewer === author ? 'finder' : 'owner',
      myCancellationConsent: myConsent, otherCancellationConsent: otherConsent,
      myDisputeReceipt: receipts[0] ?? null, canConfirm, confirmationExpired: expired, needsReview,
    });
    db.assertDone();
  }
  const db = scriptedDb(lookup(outsider, []));
  await assert.rejects(getReturnRequest(context(db, outsider), postId, requestId), { status: 404 });
  db.assertDone();
});

function actionsQuery(viewer, actions) {
  return step(/interval '168 hours'.*NOT EXISTS .*status IN \('approved', 'accepted'\).*\$2 IN \(initiator_id, counterpart_id\).*FROM public.posts p WHERE p.post_id = \$1$/,
    [postId, viewer], [actions]);
}

test('returnActions returns the available operations projected for the viewer', async () => {
  const actions = { isAuthor: false, canClose: false, canStartReturn: false, canReopen: false, activeReturnRequestId: requestId };
  const db = scriptedDb(actionsQuery(partner, actions));
  assert.deepEqual(await returnActions(db, postId, partner), actions);
  db.assertDone();
});

test('reopenPost updates an eligible closed post and rejects unauthorized or ineligible attempts', async () => {
  const allowed = scriptedDb(lockedPost('closed'), actionsQuery(author, { canReopen: true }),
    clock(beforeDue), savePost('open', beforeDue));
  assert.deepEqual(await reopenPost(context(allowed), postId), {
    ...postView('open', beforeDue), activeReturnRequestId: null, canReopen: false,
  });
  allowed.assertDone();

  const other = scriptedDb(lockedPost('closed'));
  await assert.rejects(reopenPost(context(other, partner), postId), { status: 404 });
  other.assertDone();

  const hidden = scriptedDb(lockedPost('closed', 'hidden'), actionsQuery(author, { canReopen: false }));
  await assert.rejects(reopenPost(context(hidden), postId), { status: 409 });
  hidden.assertDone();
});

function changeQueries(viewer, row = pending, status = 'pendingReturnConfirmation', at = beforeDue) {
  return [lookup(viewer, [row]), lockedPost(status), lookup(viewer, [row]), clock(at)];
}

const saveRequest = (initiatorConsent, counterpartConsent, status, at) => step(
  /^UPDATE public.post_returns SET initiator_consent = \$2, counterpart_consent = \$3, status = \$4, finished_at = \$5 WHERE request_id = \$1$/,
  [requestId, initiatorConsent, counterpartConsent, status, at],
);

test('changeReturn lets only the counterpart finish a pending return before the deadline', async () => {
  const db = scriptedDb(...changeQueries(partner), saveRequest(null, null, 'confirmed', beforeDue), savePost('returned', beforeDue));
  assert.deepEqual(await changeReturn(context(db, partner), postId, requestId), {
    ...postView('returned', beforeDue), activeReturnRequestId: null, canReopen: false,
  });
  db.assertDone();

  for (const [viewer, at] of [[author, beforeDue], [partner, dueAt], [partner, new Date(+dueAt + 1)]]) {
    const denied = scriptedDb(...changeQueries(viewer, pending, 'pendingReturnConfirmation', at));
    await assert.rejects(changeReturn(context(denied, viewer), postId, requestId),
      { status: 409, code: 'RETURN_CONFIRMATION_CONFLICT' });
    denied.assertDone();
  }
});

test('changeReturn rejects missing or no-longer-pending data before issuing an update', async () => {
  const unknown = scriptedDb(lookup(outsider, []));
  await assert.rejects(changeReturn(context(unknown, outsider), postId, requestId, true), { status: 404 });
  unknown.assertDone();

  const closed = scriptedDb(...changeQueries(partner, pending, 'closed'));
  await assert.rejects(changeReturn(context(closed, partner), postId, requestId),
    { status: 409, code: 'RETURN_CONFIRMATION_CONFLICT' });
  closed.assertDone();

  const wonByConfirmation = scriptedDb(lookup(author), lockedPost('pendingReturnConfirmation'),
    lookup(author, [{ ...pending, status: 'confirmed' }]), clock(beforeDue));
  await assert.rejects(changeReturn(context(wonByConfirmation), postId, requestId, true), { status: 409, code: undefined });
  wonByConfirmation.assertDone();
});

test('changeReturn saves each side’s consent and reopens only when both agree', async () => {
  const cases = [
    [author, pending, true, true, null, false],
    [partner, { ...pending, initiator_consent: true }, false, true, false, false],
    [partner, { ...pending, initiator_consent: true }, true, true, true, true],
    [author, { ...pending, counterpart_consent: true }, true, true, true, true],
  ];
  for (const [viewer, row, consent, initiatorConsent, counterpartConsent, cancel] of cases) {
    const status = cancel ? 'open' : 'pendingReturnConfirmation';
    const updates = [saveRequest(initiatorConsent, counterpartConsent, cancel ? 'cancelled' : 'pending', cancel ? dueAt : null)];
    if (cancel) updates.push(savePost(status, dueAt));
    const db = scriptedDb(...changeQueries(viewer, row, 'pendingReturnConfirmation', dueAt), ...updates);
    assert.deepEqual(await changeReturn(context(db, viewer), postId, requestId, consent), {
      ...postView(status, dueAt), activeReturnRequestId: cancel ? null : requestId, canReopen: false,
    });
    db.assertDone();
  }
});

test('reportReturn issues a receipt, keeps an optional note and rejects duplicate disputes', async () => {
  const note = 'Cần xem lại lần trao trả ở thư viện';
  for (const [viewer, bodyNote, rows] of [[author, note, [receipt]], [partner, undefined, [receipt]], [author, note, []]]) {
    const db = scriptedDb(lookup(viewer), {
      sql: /^INSERT INTO public.return_dispute_reports .*ON CONFLICT \(request_id, reporter_id\) DO NOTHING/,
      rows,
      check: ([id, ...args]) => {
        assert.match(id, /^[0-9a-f-]{36}$/);
        assert.deepEqual(args, [requestId, viewer, bodyNote ?? null]);
      },
    });
    const body = { reason: 'other', returnRequestId: requestId, note: bodyNote };
    if (rows.length) assert.deepEqual(await reportReturn(context(db, viewer), postId, body), receipt);
    else await assert.rejects(reportReturn(context(db, viewer), postId, body), { status: 409, code: 'POST_ALREADY_REPORTED' });
    db.assertDone();
  }

  const invalid = scriptedDb();
  await assert.rejects(reportReturn(context(invalid), postId, { reason: 'spam', returnRequestId: requestId }), { status: 400 });
  await assert.rejects(reportReturn(context(invalid), postId, { reason: 'other', returnRequestId: '' }),
    { status: 400, field: 'returnRequestId' });
  invalid.assertDone();

  const unknown = scriptedDb(lookup(outsider, []));
  await assert.rejects(reportReturn(context(unknown, outsider), postId, { reason: 'other', returnRequestId: requestId }), { status: 404 });
  unknown.assertDone();
});

test('getMyReportReceipt returns the dispute receipt only for its reporter', async () => {
  const sql = /UNION ALL .*FROM public.return_dispute_reports WHERE report_id = \$1 AND reporter_id = \$2$/;
  const db = scriptedDb(step(sql, [receipt.reportId, author], [receipt]), step(sql, [receipt.reportId, partner]));
  assert.deepEqual(await getMyReportReceipt(context(db), receipt.reportId), receipt);
  await assert.rejects(getMyReportReceipt(context(db, partner), receipt.reportId), { status: 404 });
  db.assertDone();
});

test('listReturnReviews requires granted Admin access and pages by queue timestamp and request ID', async () => {
  const admin = 'admin-1';
  const anotherAdmin = 'admin-2';
  const permission = (viewer, allowed = true) => step(
    /FROM public.return_review_readers JOIN public.identity_accounts USING \(account_id\) WHERE account_id = \$1 AND role = 'admin'$/,
    [viewer], allowed ? [{}] : [],
  );
  const queue = /LEAST\(min\(d.created_at\), CASE WHEN r.status = 'pending'.*'168 hours' <= clock_timestamp\(\).*ORDER BY queued_at, request_id LIMIT \$3$/;
  const disputed = { ...pending, queued_at: receipt.createdAt };
  const overdue = { ...pending, request_id: 'return-2', queued_at: reviewAt };
  const db = scriptedDb(
    permission(outsider, false),
    permission(admin),
    permission(admin), step(queue, [undefined, undefined, 2], [disputed, overdue]),
    permission(admin), step(queue, [receipt.createdAt.toISOString(), requestId, 2], [overdue]),
    permission(anotherAdmin),
  );
  await assert.rejects(listReturnReviews(context(db, outsider), {}, secret), { status: 403 });
  await assert.rejects(listReturnReviews(context(db, admin), { limit: '0' }, secret), { status: 400 });
  const first = await listReturnReviews(context(db, admin), { limit: '1' }, secret);
  assert.deepEqual(first.items, [summary(disputed)]);
  assert.ok(first.nextCursor);
  const next = { limit: '1', cursor: first.nextCursor };
  assert.deepEqual(await listReturnReviews(context(db, admin), next, secret), { items: [summary(overdue)], nextCursor: null });
  await assert.rejects(listReturnReviews(context(db, anotherAdmin), next, secret), { status: 400 });
  db.assertDone();
});

test('listMyNotifications scopes reminders to the recipient and keeps postId for navigation', async () => {
  const reminder = { event: 'returnReminder', resourceId: requestId, createdAt: dueAt, read: false, postId, previousNotificationId: 'n2' };
  const message = { event: 'newMessage', resourceId: 'message-1', createdAt: beforeDue, read: false, previousNotificationId: 'n1' };
  const sql = /FROM public.message_notifications WHERE recipient_account_id = \$1 UNION ALL .*FROM public.return_reminders WHERE recipient_id = \$1 UNION ALL .*FROM public.return_activity WHERE recipient_id = \$1 .*ORDER BY created_at DESC, notification_id DESC, source DESC LIMIT \$4/;
  const messageRow = { ...message, rawId: 'n1', postId: null, source: 'm' };
  const db = scriptedDb(
    step(sql, [partner, undefined, undefined, 2, ''], [{ ...reminder, rawId: 'n2', source: 'r' }, messageRow]),
    step(sql, [partner, dueAt.toISOString(), 'n2', 2, 'r'], [messageRow]),
  );
  const first = await listMyNotifications(context(db, partner), { limit: '1' }, secret);
  assert.deepEqual(first.items, [{ ...reminder, notificationId: 'r:n2' }]);
  assert.ok(first.nextCursor);
  const next = { limit: '1', cursor: first.nextCursor };
  assert.deepEqual(await listMyNotifications(context(db, partner), next, secret), {
    items: [{ ...message, notificationId: 'm:n1' }], nextCursor: null,
  });
  await assert.rejects(listMyNotifications(context(db, author), next, secret), { status: 400 });
  db.assertDone();
});

test('legacy cursor accepts an ID beginning with the new cursor prefix', async () => {
  const old = cursorCodec(secret, ['listMyNotifications', partner, 'createdAt:notificationId:desc', 1]);
  const db = scriptedDb(step(/FROM public.return_activity WHERE recipient_id = \$1/,
    [partner, dueAt.toISOString(), 'lf1:old-id', 2, ''], []));
  assert.deepEqual(await listMyNotifications(context(db, partner), { limit: '1', cursor: old.encode(dueAt, 'lf1:old-id') }, secret),
    { items: [], nextCursor: null });
  db.assertDone();
});

test('listMyNotifications rejects invalid limits and malformed source cursor positions', async () => {
  const db = scriptedDb();
  const inbox = context(db, partner);
  const codec = cursorCodec(secret, ['listMyNotifications', partner, 'createdAt:notificationId:desc', 1, 'source-v3']);
  await assert.rejects(listMyNotifications(inbox, { limit: '0' }, secret), { status: 400 });
  for (const position of ['bad-json', JSON.stringify(['n1', 'unknown'])]) {
    const cursor = codec.encode(dueAt, Buffer.from(position).toString('base64url'));
    await assert.rejects(listMyNotifications(inbox, { limit: '1', cursor }, secret), { status: 400 });
  }
  db.assertDone();
});

test('notification workers invoke the reminder routine and report claim and message delivery status', async () => {
  const claimDelivery = /^WITH pending AS .*WHERE event = 'newClaim'.*INSERT INTO public.claim_notifications/;
  const messageDelivery = /^WITH pending AS .*INSERT INTO public.message_notifications/;
  const db = scriptedDb(
    step(/^SELECT public.deliver_return_reminders\(\)$/, []),
    { sql: claimDelivery, rowCount: 1 },
    { sql: claimDelivery, rowCount: 0 },
    { sql: messageDelivery, rowCount: 1 },
    { sql: messageDelivery, rowCount: 0 },
  );
  await deliverReturnReminders(db);
  assert.equal(await deliverClaimNotifications(db), 'delivered');
  assert.equal(await deliverClaimNotifications(db), 'idle');
  assert.equal(await deliverMessageNotifications(db), 'delivered');
  assert.equal(await deliverMessageNotifications(db), 'idle');
  db.assertDone();
});
