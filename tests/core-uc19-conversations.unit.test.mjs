import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getConversation, getConversationVerification, getMessage, listConversations, listMessages, sendMessage,
} from '../apps/core/dist/modules/conversations/claim-conversations.js';
import { getMyReportReceipt, reportMessage } from '../apps/core/dist/modules/conversations/message-reports.js';
import { scriptedDb } from './support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const accountId = 'post-author';
const counterpart = 'claimant';
const secret = 'test-cursor-secret';
const conversation = {
  conversationId: 'chat-1', postId: 'found-post', interactionId: 'claim-1',
  interactionType: 'claim', mode: 'readWrite', updatedAt: at,
};
const { conversationId } = conversation;
const participant = { ...conversation, author: accountId, counterpart, historyBefore: null, historyExpired: false };
const message = { messageId: 'message-1', conversationId, senderId: counterpart, text: 'Hẹn ở thư viện', sentAt: at };
const context = (client, viewer = accountId) => ({ client, accountId: viewer, at });

function participantLookup(rows = [participant], { lock = true, viewer = accountId } = {}) {
  return {
    sql: lock
      ? /i.status IN \('approved', 'accepted'\).*\(\$1 = p.author_account_id OR \$1 = i.sender_account_id\).*FOR SHARE OF p, i$/
      : /i.status IN \('approved', 'accepted'\).*\(\$1 = p.author_account_id OR \$1 = i.sender_account_id\).*c.conversation_id = \$2$/,
    rows,
    check: args => assert.deepEqual(args, [viewer, conversationId]),
  };
}

test('listConversations scopes the inbox to participants and pages using the last returned row', async () => {
  const older = { ...conversation, conversationId: 'chat-0' };
  const sql = /i.status IN \('approved', 'accepted'\).*\(\$1 = p.author_account_id OR \$1 = i.sender_account_id\).*ORDER BY "updatedAt" DESC, c.conversation_id DESC/;
  const db = scriptedDb(
    { sql, rows: [conversation, older], check: args => assert.deepEqual(args, [accountId, undefined, undefined, 2]) },
    { sql, rows: [older], check: args => assert.deepEqual(args, [accountId, at.toISOString(), conversationId, 2]) },
  );
  const first = await listConversations(context(db), { limit: '1' }, secret);
  assert.deepEqual(first.items, [conversation]);
  assert.ok(first.nextCursor);
  const next = { limit: '1', cursor: first.nextCursor };
  assert.deepEqual(await listConversations(context(db), next, secret), { items: [older], nextCursor: null });
  await assert.rejects(listConversations(context(db, counterpart), next, secret), { status: 400 });
  db.assertDone();
});

test('getConversation exposes the public view and handles invalid or inaccessible IDs', async () => {
  const returnActions = { isAuthor: true, canClose: false, canStartReturn: false, canReopen: false, activeReturnRequestId: null };
  const db = scriptedDb(
    participantLookup([{ ...participant, mode: 'readOnly' }], { lock: false }),
    { sql: /FROM public.posts p WHERE p.post_id = \$1$/, rows: [returnActions],
      check: args => assert.deepEqual(args, [conversation.postId, accountId]) },
    participantLookup([], { lock: false }),
  );
  await assert.rejects(getConversation(context(db), 'chat\0'), { status: 400 });
  assert.deepEqual(await getConversation(context(db), conversationId), { ...conversation, mode: 'readOnly', returnActions });
  await assert.rejects(getConversation(context(db), conversationId), { status: 404 });
  db.assertDone();
});

test('getConversationVerification returns pairs from the approved Found claim to either participant', async () => {
  const pairs = [{ questionId: 'q1', questionText: 'Có dấu gì?', answerText: 'Có vết xước' }];
  for (const [viewer, viewerRole] of [[accountId, 'postAuthor'], [counterpart, 'claimant']]) {
    const db = scriptedDb(
      participantLookup([participant], { viewer }),
      { sql: /FROM public.claim_submissions.*c.claim_id = \$2/,
        rows: [{ locked: true, expired: false }],
        check: args => assert.deepEqual(args, [conversation.postId, conversation.interactionId, null]) },
      { sql: /LEFT JOIN public.claim_verification_answers.*ORDER BY q.position/, rows: pairs,
        check: args => assert.deepEqual(args, [conversation.postId, conversation.interactionId]) },
    );
    assert.deepEqual(await getConversationVerification(context(db, viewer), conversationId),
      { viewerRole, state: 'available', pairs });
    db.assertDone();
  }
});

test('getConversationVerification hides inapplicable, expired and incomplete verification data', async () => {
  const submission = { sql: /FROM public.claim_submissions.*c.claim_id = \$2/ };
  const cases = [
    { chat: { ...participant, interactionType: 'finderResponse' }, state: 'notApplicable', viewerRole: null, steps: [] },
    { chat: { ...participant, historyExpired: true }, state: 'expired', steps: [] },
    { chat: { ...participant, historyBefore: at }, state: 'expired', steps: [
      { ...submission, rows: [{ locked: true, expired: true }],
        check: args => assert.deepEqual(args, [conversation.postId, conversation.interactionId, at]) },
    ] },
    { chat: participant, state: 'unavailable', steps: [{ ...submission, rows: [{ locked: false }] }] },
    { chat: participant, state: 'unavailable', steps: [
      { ...submission, rows: [{ locked: true }] },
      { sql: /LEFT JOIN public.claim_verification_answers/, rows: [{ questionId: 'q1', answerText: null }] },
    ] },
  ];
  for (const { chat, state, viewerRole = 'postAuthor', steps } of cases) {
    const db = scriptedDb(participantLookup([chat]), ...steps);
    assert.deepEqual(await getConversationVerification(context(db), conversationId), { viewerRole, state, pairs: [] });
    db.assertDone();
  }
});

test('listMessages applies the history cutoff, paginates and rejects a cursor for another conversation', async () => {
  const historyBefore = new Date('2026-12-01T03:00:00Z');
  const older = { ...message, messageId: 'message-0' };
  const lookup = participantLookup([{ ...participant, historyBefore }]);
  const sql = /FROM public.conversation_messages .*sent_at > \$2.*ORDER BY sent_at DESC, message_id DESC/;
  const db = scriptedDb(
    lookup,
    { sql, rows: [message, older], check: args => assert.deepEqual(args, [conversationId, historyBefore, undefined, undefined, 2]) },
    lookup,
    { sql, rows: [older], check: args => assert.deepEqual(args, [conversationId, historyBefore, at.toISOString(), message.messageId, 2]) },
    { ...lookup, check: args => assert.deepEqual(args, [accountId, 'chat-other']) },
    participantLookup([{ ...participant, historyExpired: true }]),
  );
  const first = await listMessages(context(db), conversationId, { limit: '1' }, secret);
  assert.deepEqual(first.items, [message]);
  assert.ok(first.nextCursor);
  const next = { limit: '1', cursor: first.nextCursor };
  assert.deepEqual(await listMessages(context(db), conversationId, next, secret), { items: [older], nextCursor: null });
  await assert.rejects(listMessages(context(db), 'chat-other', next, secret), { status: 400 });
  assert.deepEqual(await listMessages(context(db), conversationId, {}, secret), { items: [], nextCursor: null });
  db.assertDone();
});

function messageLookup(rows = [message], cutoff = null) {
  return {
    sql: /FROM public.conversation_messages WHERE conversation_id = \$1 AND message_id = \$2.*sent_at > \$3/,
    rows,
    check: args => assert.deepEqual(args, [conversationId, message.messageId, cutoff]),
  };
}

test('getMessage returns a visible message and hides missing or expired messages', async () => {
  const db = scriptedDb(
    participantLookup(), messageLookup(),
    participantLookup([{ ...participant, historyBefore: at }]), messageLookup([], at),
    participantLookup([{ ...participant, historyExpired: true }]),
  );
  await assert.rejects(getMessage(context(db), conversationId, ''), { status: 400 });
  assert.deepEqual(await getMessage(context(db), conversationId, message.messageId), message);
  await assert.rejects(getMessage(context(db), conversationId, message.messageId), { status: 404 });
  await assert.rejects(getMessage(context(db), conversationId, message.messageId), { status: 404 });
  db.assertDone();
});

test('sendMessage saves Unicode text and queues newMessage for the counterpart', async () => {
  const text = '💬'.repeat(2000);
  const saved = { ...message, text, senderId: accountId };
  const db = scriptedDb(
    participantLookup(),
    { sql: /^INSERT INTO public.conversation_messages/, rows: [saved], check: ([id, ...args]) => {
      assert.match(id, /^[0-9a-f-]{36}$/);
      saved.messageId = id;
      assert.deepEqual(args, [conversationId, accountId, text]);
    } },
    { sql: /^UPDATE public.claim_conversations SET updated_at = GREATEST/,
      check: args => assert.deepEqual(args, [conversationId, at]) },
    { sql: /^INSERT INTO public.activity_notification_outbox.*VALUES \('newMessage'/,
      check: args => assert.deepEqual(args, [saved.messageId, counterpart, at]) },
    { sql: /^INSERT INTO public.push_events/,
      check: args => assert.deepEqual(args, [saved.messageId, counterpart, 'newMessage']) },
  );
  assert.deepEqual(await sendMessage(context(db), conversationId, { text }), saved);
  db.assertDone();
});

test('sendMessage rejects read-only conversations and invalid payloads before writing', async () => {
  const readOnly = scriptedDb(participantLookup([{ ...participant, mode: 'readOnly' }]));
  await assert.rejects(sendMessage(context(readOnly), conversationId, { text: 'Xin chào' }), { status: 409 });
  readOnly.assertDone();

  for (const body of [{ text: '  ' }, { text: 'x\0' }, { text: '💬'.repeat(2001) }, { text: 'Hi', senderId: counterpart }]) {
    const db = scriptedDb(participantLookup());
    await assert.rejects(sendMessage(context(db), conversationId, body), { status: 400 });
    db.assertDone();
  }
});

test('reportMessage checks that the message is visible and saves a receipt even in read-only mode', async () => {
  const receipt = { reportId: 'report-1', createdAt: at };
  const lookup = participantLookup([{ ...participant, mode: 'readOnly' }]);
  for (const note of [undefined, 'Nội dung lặp lại']) {
    const db = scriptedDb(lookup, messageLookup(), {
      sql: /^INSERT INTO public.message_reports/, rows: [receipt], check: ([id, ...args]) => {
        assert.match(id, /^[0-9a-f-]{36}$/);
        receipt.reportId = id;
        assert.deepEqual(args, [message.messageId, accountId, 'spam', note ?? null]);
      },
    });
    const body = note === undefined ? { reason: 'spam' } : { reason: 'spam', note };
    assert.deepEqual(await reportMessage(context(db), conversationId, message.messageId, body), receipt);
    db.assertDone();
  }
  const invalid = scriptedDb(lookup, messageLookup());
  await assert.rejects(reportMessage(context(invalid), conversationId, message.messageId, { reason: 'unknown' }), { status: 400 });
  invalid.assertDone();

  const expired = scriptedDb(participantLookup([{ ...participant, historyExpired: true }]));
  await assert.rejects(reportMessage(context(expired), conversationId, message.messageId, { reason: 'spam' }), { status: 404 });
  expired.assertDone();
});

test('getMyReportReceipt returns only an unexpired receipt scoped to the reporter', async () => {
  const receipt = { reportId: 'report-1', createdAt: at };
  const sql = /WHERE report_id = \$1 AND reporter_account_id = \$2 AND created_at \+ interval '12 months' > clock_timestamp\(\)/;
  const db = scriptedDb(
    { sql, rows: [receipt], check: args => assert.deepEqual(args, [receipt.reportId, accountId]) },
    { sql, check: args => assert.deepEqual(args, [receipt.reportId, counterpart]) },
  );
  await assert.rejects(getMyReportReceipt(context(db), ''), { status: 400 });
  assert.deepEqual(await getMyReportReceipt(context(db), receipt.reportId), receipt);
  await assert.rejects(getMyReportReceipt(context(db, counterpart), receipt.reportId), { status: 404 });
  db.assertDone();
});
