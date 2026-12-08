import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hashPassword, tokenDigest } from '../apps/core/dist/modules/identity/credentials.js';
import { expoPushProvider } from '../apps/core/dist/modules/push/expo.js';
import { enqueuePush } from '../apps/core/dist/modules/push/outbox.js';
import { createPushWorker } from '../apps/core/dist/modules/push/worker.js';

const gateway = process.env.LF_TEST_GATEWAY_URL;
assert.ok(gateway && process.env.PGPORT, 'Use an isolated local Core stack with Gateway and an exposed fixture database');
const { Pool } = createRequire(new URL('../apps/core/package.json', import.meta.url))('pg');
const db = new Pool();
const workerDb = new Pool({ user: 'identity_worker',
  password: process.env.LF_IDENTITY_WORKER_DB_PASSWORD ?? 'local-identity-worker-password' });
const password = 'push-integration-example-password';
const accounts = [];
const postId = randomUUID();

async function request(path, expected, { method = 'POST', accessToken, installation, body } = {}) {
  const response = await fetch(new URL('/api/v1/' + path, gateway), {
    method,
    headers: {
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
      ...(installation ? { 'Push-Installation': installation } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, expected, method + ' ' + path + ': ' + (await response.clone().text()).slice(0, 300));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return response;
}

async function login() {
  const accountId = randomUUID();
  const email = 'push-' + accountId + '@example.test';
  await db.query(`INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at)
    VALUES ($1, $2, $3, now())`, [accountId, email, await hashPassword(password)]);
  accounts.push(accountId);
  return (await request('auth/sessions', 200, { body: { email, password } })).json();
}

function register(session, installation, expoPushToken, expected = 204) {
  return request('me/push-devices/current', expected, {
    method: 'PUT', accessToken: session?.accessToken, installation, body: { expoPushToken },
  });
}

function unlink(session, installation) {
  return request('me/push-devices/current', 204, { method: 'DELETE', accessToken: session.accessToken, installation });
}

const sent = [];
const sentTickets = [];
const bodies = {
  developmentTest: 'Thông báo thử từ Campus Lost & Found.',
  newClaim: 'Bạn có một yêu cầu nhận đồ mới.',
  newMessage: 'Bạn có tin nhắn mới.',
};
const sentTypes = [];
let nextResponse;
const receipts = new Map();
const processNext = createPushWorker(workerDb, expoPushProvider('fake-integration-credential', async (url, options) => {
  assert.equal(options.headers.Authorization, 'Bearer fake-integration-credential');
  const input = JSON.parse(options.body);
  if (url === 'https://exp.host/--/api/v2/push/send') {
    assert.equal(input.length, 1);
    const [message] = input;
    if (message.data.type === 'returnActivity') {
      assert.deepEqual(Object.keys(message.data), ['type', 'target', 'postId', 'resourceId']);
      assert.equal(message.data.target, 'conversation');
      assert.equal(message.data.postId, postId);
      assert.match(message.data.resourceId, /^[a-f0-9-]{36}$/);
      assert.match(message.body, /Bạn đã được chọn để trao đổi|Đối tác đã xác nhận|Còn (24|12) giờ/);
    } else {
      assert.ok(Object.hasOwn(bodies, message.data.type));
      assert.deepEqual(Object.keys(message.data), ['type']);
      assert.equal(message.body, bodies[message.data.type]);
    }
    assert.equal(message.channelId, 'campus-updates');
    assert.equal(message.title, 'Campus Lost & Found');
    sent.push(message.to);
    sentTypes.push(message.data.type);
    if (nextResponse) {
      const response = nextResponse;
      nextResponse = undefined;
      return response;
    }
    const id = randomUUID();
    sentTickets.push(id);
    return Response.json({ data: [{ status: 'ok', id }] });
  }
  assert.equal(url, 'https://exp.host/--/api/v2/push/getReceipts');
  assert.equal(input.ids.length, 1);
  const [id] = input.ids;
  const receipt = receipts.get(id);
  return Response.json({ data: receipt ? { [id]: receipt } : {} });
}));

async function enqueue(recipientId, client = db, eventId = randomUUID()) {
  await enqueuePush(client, { recipientId, eventId, type: 'developmentTest' });
  return eventId;
}

async function deliveries(eventId) {
  return (await db.query(`SELECT state, failure_code, send_attempts, receipt_attempts, next_attempt_at
    FROM public.push_deliveries WHERE event_id = $1`, [eventId])).rows;
}

async function forceDue(eventId) {
  await db.query(`UPDATE public.push_deliveries SET next_attempt_at = now() WHERE event_id = $1`, [eventId]);
}

function enqueueFromCli(recipientId, eventId) {
  execFileSync(process.execPath, ['apps/core/dist/scripts/enqueue-dev-push.js', recipientId, eventId], {
    env: { ...process.env, LF_ALLOW_DEV_PUSH: '1', PGUSER: 'core_identity',
      PGPASSWORD: process.env.LF_IDENTITY_DB_PASSWORD ?? 'local-identity-password' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

try {
  const a = await login();
  const b = await login();
  const shared = randomBytes(32).toString('hex');
  const second = randomBytes(32).toString('hex');
  const other = randomBytes(32).toString('hex');
  const sharedToken = 'ExpoPushToken[' + randomUUID() + ']';
  const secondToken = 'ExpoPushToken[' + randomUUID() + ']';
  const otherToken = 'ExpoPushToken[' + randomUUID() + ']';
  await register(undefined, shared, sharedToken, 401);
  await register(a, shared, 'not-a-push-token', 400);
  await register(a, shared, sharedToken);
  await register(a, shared, sharedToken);
  await register(a, second, secondToken);
  await register(b, other, otherToken);
  await register(b, other, sharedToken, 409);
  await unlink(b, shared);

  const rolledBack = await db.connect();
  try {
    await rolledBack.query('BEGIN');
    await enqueue(a.accountId, rolledBack);
    assert.equal(await processNext(), 'idle');
    await rolledBack.query('ROLLBACK');
  } finally {
    rolledBack.release();
  }
  assert.equal(await processNext(), 'idle');

  const multi = randomUUID();
  enqueueFromCli(a.accountId, multi);
  enqueueFromCli(a.accountId, multi);
  assert.equal(await processNext(), 'push receipt');
  assert.equal(await processNext(), 'push receipt');
  assert.equal(await processNext(), 'idle');
  assert.deepEqual(sent.sort(), [sharedToken, secondToken].sort());
  assert.equal((await deliveries(multi)).length, 2);
  sentTickets.forEach(id => receipts.set(id, { status: 'ok' }));
  await forceDue(multi);
  assert.equal(await processNext(), 'push delivered');
  assert.equal(await processNext(), 'push delivered');

  await unlink(a, second);
  const delayedReceipt = await enqueue(a.accountId);
  assert.equal(await processNext(), 'push receipt');
  await forceDue(delayedReceipt);
  assert.equal(await processNext(), 'push receipt');
  assert.equal((await deliveries(delayedReceipt))[0].failure_code, 'ReceiptMissing');
  assert.equal(await processNext(), 'idle');
  const staleTicket = sentTickets.at(-1);

  const switchEvent = await enqueue(a.accountId);
  nextResponse = new Response(null, { status: 503 });
  assert.equal(await processNext(), 'push pending');
  const [retry] = await deliveries(switchEvent);
  assert.equal(retry.failure_code, 'ExpoHTTP503');
  assert.ok(+retry.next_attempt_at > Date.now());
  assert.equal(await processNext(), 'idle');
  await register(b, shared, sharedToken);
  await register(a, shared, sharedToken, 409);
  await unlink(a, shared);
  await forceDue(switchEvent);
  const beforeSkip = sent.length;
  assert.equal(await processNext(), 'push skipped');
  assert.equal(sent.length, beforeSkip);

  receipts.set(staleTicket, { status: 'error', details: { error: 'DeviceNotRegistered' } });
  await forceDue(delayedReceipt);
  assert.equal(await processNext(), 'push dead');
  const binding = await db.query('SELECT disabled_at FROM public.push_devices WHERE installation_digest = $1',
    [tokenDigest(shared)]);
  assert.deepEqual(binding.rows, [{ disabled_at: null }]);

  await unlink(b, other);
  const invalid = await enqueue(b.accountId);
  nextResponse = new Response(null, { status: 429 });
  assert.equal(await processNext(), 'push pending');
  await forceDue(invalid);
  assert.equal(await processNext(), 'push receipt');
  assert.equal((await deliveries(invalid))[0].send_attempts, 2);
  receipts.set(sentTickets.at(-1), { status: 'error', details: { error: 'DeviceNotRegistered' } });
  await forceDue(invalid);
  assert.equal(await processNext(), 'push dead');
  const disabledEvent = await enqueue(b.accountId);
  assert.equal(await processNext(), 'idle');
  assert.deepEqual(await deliveries(disabledEvent), []);

  const rotatedToken = 'ExpoPushToken[' + randomUUID() + ']';
  await register(b, shared, rotatedToken);
  await enqueue(b.accountId);
  nextResponse = Response.json({ data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] });
  assert.equal(await processNext(), 'push dead');
  assert.equal(sent.at(-1), rotatedToken);

  const authorToken = 'ExpoPushToken[' + randomUUID() + ']';
  await register(b, shared, authorToken);
  await register(a, second, secondToken);
  const questionId = randomUUID();
  await db.query(`INSERT INTO public.posts
    (post_id, type, title, description, category_id, area_id, occurred_at, published_at, status, visibility,
      author_display_name, share_url, custody, author_account_id)
    VALUES ($1, 'found', 'Ví dùng để kiểm push', 'Ví mẫu đã nhặt để kiểm UC15.', 'wallets', 'library',
      now(), now(), 'open', 'visible', 'Tác giả kiểm thử', $2, 'heldByFinder', $3)`,
  [postId, 'https://example.test/posts/' + postId, b.accountId]);
  await db.query(`INSERT INTO public.published_verification_questions (post_id, position, question_id, text)
    VALUES ($1, 1, $2, 'Ví có dấu gì ở bên trong?')`, [postId, questionId]);
  const claimsPath = `posts/${postId}/claims`;
  const body = { answers: [{ questionId, answer: 'Dấu vết riêng chỉ dùng trong bài thử' }] };
  await request(claimsPath, 404, { accessToken: b.accessToken, body });
  await request(claimsPath, 422, { accessToken: a.accessToken, body: { answers: [{ ...body.answers[0], questionId: randomUUID() }] } });
  assert.equal(await processNext(), 'idle');

  const claimResponse = await request(claimsPath, 201, { accessToken: a.accessToken, body });
  const { claimId } = await claimResponse.json();
  assert.equal(claimResponse.headers.get('location'), `/api/v1/${claimsPath}/${claimId}`);
  await request(claimsPath, 409, { accessToken: a.accessToken, body });
  const domain = await db.query(`SELECT p.event_type, p.recipient_id, e.event_type AS history_type
    FROM public.push_events p JOIN public.post_interaction_events e ON p.event_id::text = e.interaction_id
    WHERE e.post_id = $1`, [postId]);
  assert.deepEqual(domain.rows, [{ event_type: 'newClaim', recipient_id: b.accountId, history_type: 'claimSubmitted' }]);
  const previousSendCount = sent.length;
  assert.equal(await processNext(), 'push receipt');
  assert.equal(await processNext(), 'idle');
  assert.deepEqual(sent.slice(previousSendCount), [authorToken]);
  receipts.set(sentTickets.at(-1), { status: 'ok' });
  await forceDue(claimId);
  assert.equal(await processNext(), 'push delivered');

  const decision = { body: { decision: 'approve' } };
  const decisionPath = `${claimsPath}/${claimId}/decisions`;
  await request(decisionPath, 404, { ...decision, accessToken: a.accessToken });
  const approved = await request(decisionPath, 200, { ...decision, accessToken: b.accessToken });
  const { conversationId } = await approved.json();
  await request(decisionPath, 200, { ...decision, accessToken: b.accessToken });
  assert.equal(await processNext(), 'push receipt');
  assert.equal(await processNext(), 'idle');
  assert.equal(sent.at(-1), secondToken);
  assert.equal(sentTypes.at(-1), 'returnActivity');

  const messagesPath = `conversations/${conversationId}/messages`;
  await request(messagesPath, 201, { accessToken: a.accessToken, body: { text: 'Nội dung riêng dùng khi kiểm push.' } });
  assert.equal(await processNext(), 'push receipt');
  assert.equal(sent.at(-1), authorToken);
  assert.equal(sentTypes.at(-1), 'newMessage');

  const chat = await request(`conversations/${conversationId}`, 200, { method: 'GET', accessToken: b.accessToken });
  const { returnRequest: { requestId } } = await chat.json();
  await request(`posts/${postId}/return-confirmations`, 200,
    { accessToken: b.accessToken, body: { requestId, expectedEffect: 'invite' } });
  assert.equal(await processNext(), 'push receipt');
  assert.equal(sent.at(-1), secondToken);
  const reminders = async () => (await db.query(`
    SELECT a.event, p.event_id, p.recipient_id, p.event_type
    FROM public.return_activity a JOIN public.push_events p ON p.event_id = a.notification_id
    WHERE a.dedupe_key = $1 AND a.event IN ('returnReminder24', 'returnReminder12') ORDER BY a.created_at`, [requestId])).rows;
  await workerDb.query('SELECT public.deliver_return_reminders()');
  assert.deepEqual(await reminders(), []);
  await db.query("UPDATE public.post_returns SET started_at = now() - interval '145 hours' WHERE request_id = $1", [requestId]);
  await workerDb.query('SELECT public.deliver_return_reminders()');
  assert.equal(await processNext(), 'push receipt');
  assert.equal(sent.at(-1), secondToken);
  assert.equal(sentTypes.at(-1), 'returnActivity');
  await db.query("UPDATE public.post_returns SET started_at = now() - interval '157 hours' WHERE request_id = $1", [requestId]);
  await Promise.all([
    workerDb.query('SELECT public.deliver_return_reminders()'),
    workerDb.query('SELECT public.deliver_return_reminders()'),
  ]);
  assert.equal(await processNext(), 'push receipt');
  assert.equal(await processNext(), 'idle');
  assert.equal(sent.at(-1), secondToken);
  assert.equal(sentTypes.at(-1), 'returnActivity');
  const scheduled = await reminders();
  assert.deepEqual(scheduled.map(({ event, recipient_id, event_type }) => [event, recipient_id, event_type]),
    [['returnReminder24', a.accountId, 'returnActivity'], ['returnReminder12', a.accountId, 'returnActivity']]);
  assert.notEqual(scheduled[0].event_id, scheduled[1].event_id);

  const logoutEvent = await enqueue(b.accountId);
  nextResponse = new Response(null, { status: 503 });
  assert.equal(await processNext(), 'push pending');
  await request('auth/sessions/current', 204, { method: 'DELETE', accessToken: b.accessToken });
  await register(b, shared, rotatedToken, 401);
  await forceDue(logoutEvent);
  const beforeLogout = sent.length;
  assert.equal(await processNext(), 'push skipped');
  assert.equal(sent.length, beforeLogout);
  console.log('Core push integration passed (HTTPS Gateway, PostgreSQL, Core Worker, simulated Expo tickets and receipts)');
} finally {
  try {
    await db.query('DELETE FROM public.activity_notification_outbox WHERE recipient_account_id = ANY($1::uuid[])', [accounts]);
    await db.query('DELETE FROM public.return_activity WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.return_reminders WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.post_returns WHERE post_id = $1', [postId]);
    await db.query(`DELETE FROM public.conversation_messages WHERE conversation_id IN
      (SELECT conversation_id FROM public.claim_conversations WHERE post_id = $1)`, [postId]);
    await db.query('DELETE FROM public.claim_conversations WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.claim_verification_answers WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.claim_submissions WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.post_interaction_events WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.post_interactions WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.posts WHERE post_id = $1', [postId]);
    await db.query('DELETE FROM public.identity_accounts WHERE account_id = ANY($1::uuid[])', [accounts]);
  } finally {
    await Promise.all([db.end(), workerDb.end()]);
  }
}
