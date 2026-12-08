import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changeReturn, closePost, getReturnRequest, listReturnReviews, reopenPost, reportReturn, returnActions,
} from '../apps/core/dist/modules/posts/post-returns.js';
import {
  deliverMessageNotifications, deliverReturnReminders, listMyNotifications,
} from '../apps/core/dist/modules/conversations/message-notifications.js';
import { getMyReportReceipt } from '../apps/core/dist/modules/conversations/message-reports.js';
import { scriptedDb } from './support/scripted-db.mjs';

const postId = 'post-1';
const requestId = 'return-1';
const author = 'author-1';
const partner = 'partner-1';
const outsider = 'outsider-1';
const secret = 'test-cursor-secret';
const startedAt = new Date('2026-12-07T03:00:00Z');
const dueAt = new Date('2026-12-14T03:00:00Z');
const reviewAt = new Date('2026-12-14T03:00:00Z');
const beforeDue = new Date(+dueAt - 1);
const receipt = { reportId: 'report-1', createdAt: beforeDue };
const pending = {
  request_id: requestId, post_id: postId, interaction_id: 'interaction-1',
  initiator_id: author, counterpart_id: partner, started_at: startedAt, status: 'pending',
  interaction_kind: 'claim', author_account_id: author, deadline_at: dueAt,
  initiator_confirmed_at: null, counterpart_confirmed_at: null, finished_at: null, cancelled_by: null,
  conversation_id: 'chat-1',
};
const context = (client, accountId = author) => ({ client, accountId });
const step = (sql, args, rows = []) => ({ sql, rows, check: actual => assert.deepEqual(actual, args) });

function lockedPost(status, visibility = 'visible', authorId = author) {
  const rows = status === null ? [] : [{ author_account_id: authorId, status, visibility, lifecycle_changed_at: startedAt }];
  return step(/FROM public.posts WHERE post_id = \$1 FOR UPDATE$/, [postId], rows);
}

function lookup(viewer, rows = [pending]) {
  return step(/WHERE r.post_id = \$1 AND r.request_id = \$2 AND \$3 IN \(r.initiator_id, r.counterpart_id\)$/,
    [postId, requestId, viewer], rows);
}

const clock = at => step(/^SELECT date_trunc\(\x27milliseconds\x27, clock_timestamp\(\)\) AS at$/, [], [{ at }]);
const receiptQuery = (id, viewer, rows = []) => step(/FROM public.return_dispute_reports WHERE request_id = \$1 AND reporter_id = \$2$/,
  [id, viewer], rows);
const postView = (status, updatedAt) => ({ postId, status, visibility: 'visible', updatedAt });
const savePost = (status, at) => step(/^UPDATE public.posts SET status = \$2, lifecycle_changed_at = \$3/,
  [postId, status, at], [postView(status, at)]);

function summary(row = pending) {
  return {
    requestId: row.request_id, postId, interactionId: row.interaction_id, status: row.status,
    startedAt, confirmationDueAt: dueAt, finishedAt: row.finished_at,
  };
}

const actionsQuery = rows => step(/AS "canReopen".*FROM public.posts p LEFT JOIN public.post_returns/,
  [postId, author], rows);

test('ordinary closure only updates an authorized open post with no active return', async () => {
  for (const reason of ['resolvedElsewhere', 'postedByMistake', 'noLongerNeeded']) {
    const db = scriptedDb(lockedPost('open'), actionsQuery([{ canClose: true }]), clock(startedAt),
      { sql: /^WITH ended AS .*SET status = 'superseded', end_reason = 'closed'.*'itemClosed'/ },
      savePost('closed', startedAt));
    assert.deepEqual(await closePost(context(db), postId, { reason }), postView('closed', startedAt));
    db.assertDone();
  }
  const active = scriptedDb(lockedPost('open'), actionsQuery([{ canClose: false }]));
  await assert.rejects(closePost(context(active), postId, { reason: 'postedByMistake' }), { status: 409 });
  active.assertDone();
  const old = scriptedDb(lockedPost('open'), actionsQuery([{ canClose: false }]));
  await assert.rejects(closePost(context(old), postId, { reason: 'returnedViaApp' }), { status: 409 });
  old.assertDone();
  const denied = scriptedDb(lockedPost('open'));
  await assert.rejects(closePost(context(denied, outsider), postId, { reason: 'postedByMistake' }), { status: 404 });
  denied.assertDone();
});

test('owner can reopen eligible closure and Core keeps the old operation shape', async () => {
  const allowed = { canReopen: true };
  const db = scriptedDb(lockedPost('closed'), actionsQuery([allowed]), clock(beforeDue), savePost('open', beforeDue));
  assert.deepEqual(await reopenPost(context(db), postId), {
    ...postView('open', beforeDue), activeReturnRequestId: null, canReopen: false,
  });
  db.assertDone();
  const denied = scriptedDb(lockedPost('closed'), actionsQuery([{ canReopen: false }]));
  await assert.rejects(reopenPost(context(denied), postId), { status: 409 });
  denied.assertDone();
  const projection = scriptedDb(actionsQuery([allowed]));
  assert.deepEqual(await returnActions(projection, postId, author), allowed);
  projection.assertDone();
});

test('return views distinguish finder and owner on Found and Lost and apply the precise deadline', async () => {
  for (const [kind, viewerRole] of [['claim', 'owner'], ['response', 'finder']]) {
    const row = { ...pending, interaction_kind: kind, initiator_confirmed_at: startedAt };
    for (const at of [beforeDue, dueAt]) {
      const db = scriptedDb(lookup(partner, [row]), clock(at), receiptQuery(requestId, partner));
      const eligible = at === beforeDue;
      assert.deepEqual(await getReturnRequest(context(db, partner), postId, requestId), {
        ...summary(), status: eligible ? 'pending' : 'expired', finishedAt: eligible ? null : dueAt,
        viewerRole, conversationId: row.conversation_id, myConfirmed: false, otherConfirmed: true,
        cancelledBy: null, myDisputeReceipt: null, canConfirm: eligible, canCancel: eligible,
      });
      db.assertDone();
    }
  }
  const denied = scriptedDb(lookup(outsider, []));
  await assert.rejects(getReturnRequest(context(denied, outsider), postId, requestId), { status: 404 });
  denied.assertDone();
});

test('confirmation checks the promised effect and serializes expiry after taking the post lock', async () => {
  const otherConfirmed = { ...pending, initiator_confirmed_at: startedAt };
  const stale = scriptedDb(lookup(partner), lockedPost('open'), lookup(partner, [otherConfirmed]), clock(beforeDue));
  await assert.rejects(changeReturn(context(stale, partner), postId, requestId, 'invite'),
    { status: 409, code: 'RETURN_CONFIRMATION_CONFLICT' });
  stale.assertDone();
  for (const action of ['invite', 'cancel']) {
    const expired = scriptedDb(lookup(partner), lockedPost('open'), lookup(partner), clock(dueAt),
      step(/finish_post_return\(\$1, 'expired', \$2, NULL\)/, [requestId, dueAt]));
    assert.equal(await changeReturn(context(expired, partner), postId, requestId, action), null);
    expired.assertDone();
  }
});

test('first confirmation writes the viewer confirmation and one invitation, and replays preserve the result', async () => {
  const confirmed = { ...pending, initiator_confirmed_at: beforeDue };
  const db = scriptedDb(lookup(author), lockedPost('open'), lookup(author), clock(beforeDue),
    step(/^UPDATE public.post_returns SET initiator_confirmed_at/, [requestId, beforeDue]),
    step(/VALUES \('returnInvitation'/, [postId, pending.conversation_id, partner, beforeDue, requestId]),
    step(/^UPDATE public.claim_conversations/, [pending.conversation_id, beforeDue]),
    lookup(author, [confirmed]), clock(beforeDue), receiptQuery(requestId, author));
  const result = await changeReturn(context(db), postId, requestId, 'invite');
  assert.equal(result.myConfirmed, true);
  assert.equal(result.confirmationDueAt, dueAt);
  db.assertDone();
  const replay = scriptedDb(lookup(author), lockedPost('open'), lookup(author, [confirmed]), clock(beforeDue),
    clock(beforeDue), receiptQuery(requestId, author));
  assert.deepEqual(await changeReturn(context(replay), postId, requestId, 'invite'), result);
  replay.assertDone();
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
  const queue = /min\(d.created_at\) AS queued_at FROM public.post_returns r JOIN public.return_dispute_reports.*ORDER BY queued_at, request_id LIMIT \$3$/;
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
  const reminder = { notificationId: 'n2', event: 'returnReminder', resourceId: requestId, createdAt: dueAt, read: false, postId };
  const message = { notificationId: 'n1', event: 'newMessage', resourceId: 'message-1', createdAt: beforeDue, read: false };
  const sql = /WHERE n.recipient_account_id = \$1 UNION ALL .*WHERE n.recipient_id = \$1 UNION ALL .*FROM public.return_activity a.*WHERE a.recipient_id = \$1.*ORDER BY created_at DESC, notification_id DESC LIMIT \$4$/;
  const db = scriptedDb(
    step(sql, [partner, undefined, undefined, 2], [reminder, { ...message, postId: null }]),
    step(sql, [partner, dueAt.toISOString(), reminder.notificationId, 2], [{ ...message, postId: null }]),
  );
  const first = await listMyNotifications(context(db, partner), { limit: '1' }, secret);
  assert.deepEqual(first.items, [reminder]);
  assert.ok(first.nextCursor);
  const next = { limit: '1', cursor: first.nextCursor };
  assert.deepEqual(await listMyNotifications(context(db, partner), next, secret), { items: [message], nextCursor: null });
  await assert.rejects(listMyNotifications(context(db, author), next, secret), { status: 400 });
  db.assertDone();
});

test('notification workers invoke the reminder routine and report message delivery status', async () => {
  const messageDelivery = /^WITH pending AS .*INSERT INTO public.message_notifications/;
  const db = scriptedDb(
    step(/^SELECT public.deliver_return_reminders\(\)$/, []),
    { sql: messageDelivery, rowCount: 1 },
    { sql: messageDelivery, rowCount: 0 },
  );
  await deliverReturnReminders(db);
  assert.equal(await deliverMessageNotifications(db), 'delivered');
  assert.equal(await deliverMessageNotifications(db), 'idle');
  db.assertDone();
});
