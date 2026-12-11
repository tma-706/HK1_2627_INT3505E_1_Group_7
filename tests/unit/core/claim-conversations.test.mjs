import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerClaimConversationRoutes } from '../../../apps/core/dist/modules/claims/claim-conversation-routes.js';
import {
  getConversation, getConversationVerification, getMessage, listConversations, listMessages, sendMessage,
} from '../../../apps/core/dist/modules/conversations/claim-conversations.js';
import { getMyReportReceipt, reportMessage } from '../../../apps/core/dist/modules/conversations/message-reports.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const accountId = 'post-author';
const counterpart = 'claimant';
const secret = 'test-cursor-secret';
const conversation = {
  conversationId: 'chat-1', postId: 'found-post', interactionId: 'claim-1',
  interactionType: 'claim', mode: 'readWrite', updatedAt: at, canCancelMatch: true,
};
const { conversationId } = conversation;
const participant = { ...conversation, author: accountId, counterpart, historyBefore: null, historyExpired: false };
const message = { messageId: 'message-1', conversationId, senderId: counterpart, text: 'Hẹn ở thư viện', sentAt: at };
const context = (client, viewer = accountId) => ({ client, accountId: viewer, at });

function participantLookup(rows = [participant], { lock = true, viewer = accountId } = {}) {
  return {
    sql: lock
      ? /i.status IN \('approved', 'accepted'\).*\(\$1 = p.author_account_id OR \$1 = i.sender_account_id\).*FOR SHARE OF p$/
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
    participantLookup([{ ...participant, mode: 'readOnly', canCancelMatch: false }], { lock: false }),
    { sql: /FROM public.posts p WHERE p.post_id = \$1$/, rows: [returnActions],
      check: args => assert.deepEqual(args, [conversation.postId, accountId]) },
    participantLookup([], { lock: false }),
  );
  await assert.rejects(getConversation(context(db), 'chat\0'), { status: 400 });
  assert.deepEqual(await getConversation(context(db), conversationId), { ...conversation, mode: 'readOnly', canCancelMatch: false, returnActions });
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

test('sendMessage saves Unicode text without queuing a notification', async () => {
  const text = '💬'.repeat(2000);
  const saved = { ...message, text, senderId: accountId };
  const db = scriptedDb(
    participantLookup(),
    participantLookup([participant], { lock: false }),
    { sql: /^INSERT INTO public.conversation_messages/, rows: [saved], check: ([id, ...args]) => {
      assert.match(id, /^[0-9a-f-]{36}$/);
      saved.messageId = id;
      assert.deepEqual(args, [conversationId, accountId, text]);
    } },
    { sql: /^UPDATE public.claim_conversations SET updated_at = GREATEST/,
      check: args => assert.deepEqual(args, [conversationId, at]) },
  );
  assert.deepEqual(await sendMessage(context(db), conversationId, { text }), saved);
  db.assertDone();
});

test('sendMessage rejects read-only conversations and invalid payloads before writing', async () => {
  const readOnly = scriptedDb(participantLookup(), participantLookup([{ ...participant, mode: 'readOnly' }], { lock: false }));
  await assert.rejects(sendMessage(context(readOnly), conversationId, { text: 'Xin chào' }), { status: 409 });
  readOnly.assertDone();

  for (const body of [{ text: '  ' }, { text: 'x\0' }, { text: '💬'.repeat(2001) }, { text: 'Hi', senderId: counterpart }]) {
    const db = scriptedDb(participantLookup(), participantLookup([participant], { lock: false }));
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

function conversationApi(t, db, expectedSessionModes, storage) {
  const token = 'a'.repeat(43);
  const modes = [];
  const app = Fastify();
  t.after(() => app.close());
  t.after(() => {
    assert.deepEqual(modes, expectedSessionModes);
    db.assertDone();
  });
  app.register(scope => registerClaimConversationRoutes(scope, {
    async withSession(actualToken, write, run) {
      modes.push(write);
      if (actualToken !== token) return { status: 'invalidSession' };
      return { status: 'allowed', value: await run(db, { account_id: accountId }, { expires_at: at }, at) };
    },
  }, secret, 'https://core.example', storage));
  return (url, payload, authenticated = true) => app.inject({
    url, method: payload ? 'POST' : 'GET', payload,
    headers: authenticated ? { authorization: 'Bearer ' + token } : {},
  });
}

test('UC-19 HTTP sends and reads a message and exposes only the reporter receipt', async t => {
  const saved = { ...message, senderId: accountId };
  const receipt = { reportId: '', createdAt: at };
  const db = scriptedDb(
    participantLookup(),
    participantLookup([participant], { lock: false }),
    { sql: /^INSERT INTO public.conversation_messages/, rows: [saved], check: ([id, ...args]) => {
      saved.messageId = id;
      assert.deepEqual(args, [conversationId, accountId, saved.text]);
    } },
    { sql: /^UPDATE public.claim_conversations SET updated_at/, check: args => assert.deepEqual(args, [conversationId, at]) },
    participantLookup(),
    { sql: /FROM public.conversation_messages WHERE conversation_id = \$1 AND message_id = \$2/, rows: [saved],
      check: args => assert.deepEqual(args, [conversationId, saved.messageId, null]) },
    participantLookup(), messageLookup(),
    { sql: /^INSERT INTO public.message_reports/, rows: [receipt], check: ([id, ...args]) => {
      assert.match(id, /^[0-9a-f-]{36}$/);
      receipt.reportId = id;
      assert.deepEqual(args, [message.messageId, accountId, 'spam', null]);
    } },
    { sql: /FROM public.message_reports WHERE report_id = \$1 AND reporter_account_id = \$2/,
      rows: [receipt], check: args => assert.deepEqual(args, [receipt.reportId, accountId]) },
  );
  const inject = conversationApi(t, db, [false, true, false, true, false]);
  const base = '/api/v1/conversations/' + conversationId + '/messages';
  const denied = await inject(base, undefined, false);
  assert.equal(denied.statusCode, 401, denied.body);
  assert.equal(denied.headers['cache-control'], 'no-store');
  const sent = await inject(base, { text: saved.text });
  assert.equal(sent.statusCode, 201, sent.body);
  assert.equal(sent.headers.location, base + '/' + saved.messageId);
  assert.equal(sent.headers['cache-control'], 'no-store');
  const read = await inject(sent.headers.location);
  assert.equal(read.statusCode, 200, read.body);
  assert.deepEqual(read.json(), { ...saved, sentAt: at.toISOString() });
  const reported = await inject(base + '/' + message.messageId + '/reports', { reason: 'spam' });
  assert.equal(reported.statusCode, 201, reported.body);
  assert.equal(reported.headers.location, '/api/v1/me/reports/' + receipt.reportId);
  const received = await inject(reported.headers.location);
  assert.equal(received.statusCode, 200, received.body);
  assert.deepEqual(reported.json(), { reportId: receipt.reportId, createdAt: at.toISOString() });
  assert.deepEqual(received.json(), reported.json());
  assert.equal(received.headers['cache-control'], 'no-store');
});

test('UC-19 HTTP lists private chat, verification and notifications through their read routes', async t => {
  const pairs = [{ questionId: 'q1', questionText: 'Có dấu gì?', answerText: 'Có vết xước' }];
  const reminder = { notificationId: 'reminder-1', event: 'returnReminder', postId: conversation.postId,
    resourceId: 'return-1', createdAt: at, read: false };
  const returnActions = { canStartReturn: true };
  const db = scriptedDb(
    { sql: /ORDER BY "updatedAt" DESC, c.conversation_id DESC/, rows: [conversation],
      check: args => assert.deepEqual(args, [accountId, undefined, undefined, 2]) },
    participantLookup([participant], { lock: false }),
    { sql: /FROM public.posts p WHERE p.post_id = \$1$/, rows: [returnActions],
      check: args => assert.deepEqual(args, [conversation.postId, accountId]) },
    participantLookup(),
    { sql: /FROM public.claim_submissions.*c.claim_id = \$2/, rows: [{ locked: true, expired: false }] },
    { sql: /LEFT JOIN public.claim_verification_answers/, rows: pairs },
    participantLookup(),
    { sql: /FROM public.conversation_messages .*ORDER BY sent_at DESC/, rows: [message],
      check: args => assert.deepEqual(args, [conversationId, null, undefined, undefined, 2]) },
    { sql: /FROM public.claim_notifications.*FROM public.return_reminders r.*WHERE r.recipient_id = \$1/,
      rows: [reminder], check: args => assert.deepEqual(args, [accountId, undefined, undefined, 2]) },
    participantLookup([], { lock: false }),
  );
  const inject = conversationApi(t, db, [false, false, false, false, false, false]);
  const base = '/api/v1/conversations';
  for (const [path, body] of [
    [base + '?limit=1', { items: [{ ...conversation, updatedAt: at.toISOString() }], nextCursor: null }],
    [base + '/' + conversationId, { ...conversation, updatedAt: at.toISOString(), returnActions }],
    [base + '/' + conversationId + '/verification', { viewerRole: 'postAuthor', state: 'available', pairs }],
    [base + '/' + conversationId + '/messages?limit=1', { items: [{ ...message, sentAt: at.toISOString() }], nextCursor: null }],
    ['/api/v1/me/notifications?limit=1', { items: [{ ...reminder, createdAt: at.toISOString() }], nextCursor: null }],
  ]) {
    const response = await inject(path);
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(response.json(), body);
  }
  const unavailable = await inject(base + '/' + conversationId);
  assert.equal(unavailable.statusCode, 404, unavailable.body);
  assert.equal(unavailable.json().code, 'RESOURCE_NOT_FOUND');
});


test('interaction item exposes only the first authorized image and signs nonpublic renditions', async t => {
  const sql = /ORDER BY position LIMIT 1.*p.type = 'lost' AND p.author_account_id = \$1.*p.type = 'found' AND p.visibility = 'visible'.*i.sender_account_id = \$1/;
  const item = { title: 'Gấu bông', imageId: 'first', key: 'renditions/posts/first.webp', publicPhoto: true };
  const lookup = (rows) => ({ sql, rows, check: args => assert.deepEqual(args, [accountId, conversation.postId]) });
  const db = scriptedDb(lookup([item]), lookup([{ ...item, publicPhoto: false }]), lookup([]));
  const privateUrl = 'https://core.example/_media/preview?token=signed';
  const inject = conversationApi(t, db, [false, false, false, false], {
    async signPostPreview(key, type, expiresAt) {
      assert.deepEqual([key, type, expiresAt], [item.key, 'image/webp', at]);
      return privateUrl;
    },
  });
  const path = '/api/v1/posts/' + conversation.postId + '/interaction-item';
  assert.equal((await inject(path, undefined, false)).statusCode, 401);
  const publicItem = await inject(path);
  assert.equal(publicItem.statusCode, 200);
  assert.equal(publicItem.headers['cache-control'], 'no-store');
  assert.deepEqual(publicItem.json(), { title: item.title,
    photo: { imageId: item.imageId, url: 'https://core.example/api/v1/posts/found-post/photos/first' } });
  const privateItem = await inject(path);
  assert.equal(privateItem.statusCode, 200);
  assert.deepEqual(privateItem.json(), { title: item.title, photo: { imageId: item.imageId, url: privateUrl } });
  assert.equal((await inject(path)).statusCode, 404);
});
