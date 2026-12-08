import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hashPassword } from '../../../apps/core/dist/modules/identity/credentials.js';

// Run only against a disposable integration stack. Seed verified accounts and
// visible Found posts, then perform all claims and chat writes over Core HTTP.
const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'campus-claim-chat';
const { Client, escapeLiteral } = createRequire(new URL('../../../apps/core/package.json', import.meta.url))('pg');
const dbUrl = process.env.LF_TEST_ADMIN_DATABASE_URL;
const admin = dbUrl && new Client({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
const password = 'integration-only-claim-chat-password';

async function sql(statement) {
  if (admin) {
    const result = await admin.query(statement);
    const lastResult = Array.isArray(result) ? result.at(-1) : result;
    const row = lastResult.rows[0];
    return row && Object.values(row)[0];
  }
  return execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

async function request(path, session, method = 'GET', body) {
  return fetch(new URL('/api/v1/' + path, gateway), {
    method, signal: AbortSignal.timeout(15000), redirect: 'error',
    headers: {
      ...(session && { Authorization: 'Bearer ' + session.accessToken }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function api(path, status, session, method = 'GET', body) {
  const response = await request(path, session, method, body);
  assert.equal(response.status, status, method + ' ' + path);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (status >= 400) assert.match(response.headers.get('content-type') ?? '', /^application\/problem\+json/);
  const value = await response.json();
  if (status >= 400) assert.equal(value.status, status);
  return { value, location: response.headers.get('location') };
}

function makeAccount() {
  const id = randomUUID();
  return { id, email: 'claim-chat-' + id + '@example.test' };
}

function makePost() {
  return { id: randomUUID(), question: randomUUID() };
}

async function login(account) {
  const { value } = await api('auth/sessions', 200, undefined, 'POST', { email: account.email, password });
  assert.equal(value.accountId, account.id);
  return value;
}

async function submit(post, session) {
  const base = 'posts/' + post.id;
  const { value: { questions } } = await api(base + '/claim-questions', 200, session);
  assert.deepEqual(questions.map(question => question.questionId), [post.question]);
  const answers = [{ questionId: questions[0].questionId, answer: 'Có đường chỉ xanh ở mặt trong.' }];
  const { value: claim, location } = await api(base + '/claims', 201, session, 'POST', { answers });
  assert.equal(location, '/api/v1/' + base + '/claims/' + claim.claimId);
  assert.equal(claim.status, 'pending');
  assert.equal(claim.conversationId, null);
  assert.deepEqual(claim.answers, answers);
  return claim;
}

async function checkReturns(owner, counterpart, reviewer) {
  const postIds = [randomUUID(), randomUUID()];
  for (const postId of postIds) {
    const claimId = randomUUID();
    await sql(`BEGIN;
      INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
        occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url, custody)
      VALUES ('${postId}', 'found', 'Ví thử trao trả', 'Bài thử nghiệm trao trả.', 'accessories', 'vnu-xuan-thuy',
        now(), now(), 'open', 'visible', 'Tác giả thử nghiệm', '${owner.accountId}', '/posts/${postId}', 'heldByFinder');
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
        sender_account_id, status, author_readable)
      VALUES ('claim', '${claimId}', '${postId}', 'found', '${counterpart.accountId}', 'approved', true);
      COMMIT;`);
  }

  const start = async postId => {
    const base = 'posts/' + postId;
    const started = await api(base + '/closures', 200, owner, 'POST', { reason: 'returnedViaApp' });
    assert.equal(started.value.status, 'pendingReturnConfirmation');
    const { requestId } = started.value.returnRequest;
    assert.match(requestId, /^[a-f0-9-]{36}$/);
    return { postId, requestId, path: base + '/return-requests/' + requestId, confirm: base + '/return-confirmations' };
  };
  const boundary = await start(postIds[0]);
  await sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '48 hours'
    WHERE request_id = '${boundary.requestId}'`);
  const remindersFor = async session => (await api('me/notifications', 200, session)).value.items
    .filter(item => item.event === 'returnReminder' && item.resourceId === boundary.requestId);
  let reminders = [];
  for (let attempt = 0; attempt < 20 && reminders.length < 2; attempt++) {
    reminders = await remindersFor(counterpart);
    if (reminders.length < 2) await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.equal(reminders.length, 2);
  assert.ok(reminders.every(item => item.postId === boundary.postId));
  assert.deepEqual(await remindersFor(owner), []);
  await sql('SET ROLE identity_worker; SELECT public.deliver_return_reminders(); RESET ROLE;');
  assert.deepEqual(await remindersFor(counterpart), reminders);

  await sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '71 hours 59 minutes'
    WHERE request_id = '${boundary.requestId}'`);
  assert.equal((await api(boundary.path, 200, counterpart)).value.canConfirm, true);
  await sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '72 hours'
    WHERE request_id = '${boundary.requestId}'`);
  assert.equal((await api(boundary.confirm, 409, counterpart, 'POST', { requestId: boundary.requestId })).value.code,
    'RETURN_CONFIRMATION_CONFLICT');
  const expired = (await api(boundary.path, 200, counterpart)).value;
  assert.equal(expired.status, 'pending');
  assert.equal(expired.confirmationExpired, true);

  await sql(`BEGIN;
    UPDATE public.identity_accounts SET role = 'admin' WHERE account_id = '${reviewer.accountId}';
    INSERT INTO public.return_review_readers (account_id) VALUES ('${reviewer.accountId}');
    UPDATE public.post_returns SET started_at = clock_timestamp() - interval '167 hours 59 minutes'
    WHERE request_id = '${boundary.requestId}';
    COMMIT;`);
  const inQueue = async () => (await api('admin/return-reviews', 200, reviewer)).value.items
    .some(item => item.requestId === boundary.requestId);
  assert.equal(await inQueue(), false);
  await sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '168 hours'
    WHERE request_id = '${boundary.requestId}'`);
  assert.equal(await inQueue(), true);

  const race = await start(postIds[1]);
  const cancellation = race.path + '/my-cancellation';
  const firstConsent = await api(cancellation, 200, owner, 'PUT', { agreed: true });
  assert.equal(firstConsent.value.status, 'pendingReturnConfirmation');
  const outcomes = await Promise.all([
    request(race.confirm, counterpart, 'POST', { requestId: race.requestId }),
    request(cancellation, counterpart, 'PUT', { agreed: true }),
  ]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
  const returned = outcomes[0].status === 200;
  const expectedPost = returned ? 'returned' : 'open';
  assert.equal((await api(race.path, 200, counterpart)).value.status, returned ? 'confirmed' : 'cancelled');
  const finalPost = (await api('me/posts/' + race.postId, 200, owner)).value;
  assert.equal(finalPost.status, expectedPost);
  assert.equal(finalPost.returnActions.activeReturnRequestId, null);
  console.log('UC10 Worker reminders, deadlines, and confirm-versus-cancel transaction passed.');
}

async function run() {
  assert.equal(await sql("SELECT version FROM public.schema_migrations WHERE version = '018'"), '018');
  const ownerAccount = makeAccount();
  const firstAccount = makeAccount();
  const secondAccount = makeAccount();
  const outsiderAccount = makeAccount();
  const unverifiedAccount = makeAccount();
  const post = makePost();
  const rejectionPost = makePost();
  const hash = escapeLiteral(await hashPassword(password));
  const accountValues = [ownerAccount, firstAccount, secondAccount, outsiderAccount, unverifiedAccount].map(account =>
    '(' + [escapeLiteral(account.id), escapeLiteral(account.email), hash,
      account === unverifiedAccount ? 'NULL' : 'clock_timestamp()'].join(',') + ')');
  const postValues = [post, rejectionPost].map(({ id }) => "('" + id + "', 'found', 'Ví thử nghiệm UC19', " +
    "'Một chiếc ví được tìm thấy gần thư viện.', 'accessories', 'vnu-xuan-thuy', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, " +
    "'open', 'visible', 'Người nhặt thử nghiệm', '" + ownerAccount.id + "', '/posts/" + id + "', 'heldByFinder')");
  const questionValues = [post, rejectionPost].map(({ id, question }) =>
    "('" + id + "', 1, '" + question + "', 'Bên trong ví có dấu hiệu gì?')");
  await sql(
    'BEGIN; INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at) VALUES ' +
    accountValues.join(',') + '; INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, ' +
    'occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url, custody) VALUES ' +
    postValues.join(',') + '; INSERT INTO public.published_verification_questions (post_id, position, question_id, text) VALUES ' +
    questionValues.join(',') + '; COMMIT;',
  );

  await api('auth/sessions', 403, undefined, 'POST', { email: unverifiedAccount.email, password });
  const owner = await login(ownerAccount);
  const first = await login(firstAccount);
  const second = await login(secondAccount);
  const outsider = await login(outsiderAccount);
  const base = 'posts/' + post.id;
  const firstDetail = await request(base, first);
  const ownerDetail = await request(base, owner);
  assert.equal(firstDetail.status, 200);
  assert.equal(ownerDetail.status, 200);
  assert.equal((await firstDetail.json()).postId, (await ownerDetail.json()).postId);
  assert.equal((await api('me/posts/' + post.id, 200, owner)).value.postId, post.id);
  await api('me/posts/' + post.id, 404, first);

  const [firstClaim, secondClaim] = await Promise.all([submit(post, first), submit(post, second)]);
  assert.equal((await api('conversations', 200, first)).value.items.length, 0);
  await api('conversations/' + firstClaim.claimId, 404, first);
  await api('conversations/' + firstClaim.claimId + '/messages', 404, first, 'POST', { text: 'Chưa được duyệt.' });
  await api(base + '/claims', 404, first);
  await api(base + '/claims/' + firstClaim.claimId, 404, outsider);
  await api(base + '/claims/' + firstClaim.claimId + '/decisions', 404, first, 'POST', { decision: 'approve' });
  await sql("UPDATE public.claim_submissions SET created_at = CASE WHEN claim_id = '" + firstClaim.claimId +
    "' THEN timestamptz '2026-11-24T05:00:00.987654Z' ELSE timestamptz '2026-11-24T05:00:00.987123Z' END " +
    "WHERE post_id = '" + post.id + "'");
  const { value: ownerPage } = await api(base + '/claims?limit=1', 200, owner);
  assert.equal(ownerPage.items.length, 1);
  assert.equal(ownerPage.items[0].answers, undefined);
  assert.equal(ownerPage.items[0].cursorAt, undefined);
  assert.ok(ownerPage.nextCursor);
  const cursorQuery = '&cursor=' + encodeURIComponent(ownerPage.nextCursor);
  const { value: nextOwnerPage } = await api(base + '/claims?limit=1' + cursorQuery, 200, owner);
  assert.equal(nextOwnerPage.nextCursor, null);
  assert.deepEqual(new Set([ownerPage.items[0].claimId, nextOwnerPage.items[0].claimId]),
    new Set([firstClaim.claimId, secondClaim.claimId]));
  await api('me/claims?limit=1' + cursorQuery, 400, owner);
  assert.deepEqual((await api('me/claims?role=sent', 200, first)).value.items.map(row => [row.claimId, row.role]),
    [[firstClaim.claimId, 'sent']]);
  assert.equal((await api('me/claims?role=received', 200, owner)).value.items.length, 2);
  assert.deepEqual((await api('me/claims?role=received', 200, first)).value, { items: [], nextCursor: null });

  const decide = (claim, decision) =>
    request('posts/' + claim.postId + '/claims/' + claim.claimId + '/decisions', owner, 'POST', { decision });
  const decisions = await Promise.all([decide(firstClaim, 'approve'), decide(firstClaim, 'approve'), decide(secondClaim, 'approve')]);
  assert.deepEqual(decisions.map(response => response.status).sort(), [200, 409, 409]);
  for (const response of decisions) {
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (response.status === 409) assert.equal((await response.json()).code, 'CLAIM_DECISION_CONFLICT');
  }
  const approved = await decisions.find(response => response.status === 200).json();
  assert.equal(approved.status, 'approved');
  assert.ok(approved.conversationId);
  assert.equal(String(await sql("SELECT count(*) FROM public.claim_conversations WHERE post_id = '" + post.id + "'")), '1');
  const [winner, winnerAccount, loser, supersededClaim] = approved.claimId === firstClaim.claimId
    ? [first, firstAccount, second, secondClaim] : [second, secondAccount, first, firstClaim];
  assert.deepEqual((await api(base + '/claims/' + approved.claimId, 200, winner)).value, approved);
  const { value: superseded } = await api(base + '/claims/' + supersededClaim.claimId, 200, loser);
  assert.equal(superseded.status, 'superseded');
  assert.equal(superseded.conversationId, null);
  await api(base + '/claim-questions', 409, outsider);
  await api(base + '/claims', 409, outsider, 'POST', { answers: [{ questionId: post.question, answer: 'Thử.' }] });

  const rejectedClaim = await submit(rejectionPost, outsider);
  const rejected = await decide(rejectedClaim, 'reject');
  assert.equal(rejected.status, 200);
  const rejection = await rejected.json();
  assert.equal(rejection.status, 'rejected');
  assert.equal(rejection.conversationId, null);
  assert.equal((await decide(rejectedClaim, 'approve')).status, 409);
  const expectedRecipients = [
    [firstClaim.claimId, first.accountId], [secondClaim.claimId, second.accountId], [rejectedClaim.claimId, outsider.accountId],
  ];
  const claimIds = expectedRecipients.map(([claimId]) => escapeLiteral(claimId)).join(',');
  const decisionRecipients = await sql(`SELECT jsonb_agg(jsonb_build_array(resource_id, recipient_account_id))
    FROM public.activity_notification_outbox WHERE event = 'claimDecision' AND resource_id IN (${claimIds})`);
  const actualRecipients = typeof decisionRecipients === 'string' ? JSON.parse(decisionRecipients) : decisionRecipients;
  assert.deepEqual(actualRecipients.sort(), expectedRecipients.sort());

  const chat = 'conversations/' + approved.conversationId;
  const messages = chat + '/messages';
  const verification = chat + '/verification';
  for (const [session, viewerRole] of [[owner, 'postAuthor'], [winner, 'claimant']]) {
    const { value } = await api(verification, 200, session);
    assert.deepEqual(value, { viewerRole, state: 'available', pairs: [{
      questionId: post.question, questionText: 'Bên trong ví có dấu hiệu gì?',
      answerText: 'Có đường chỉ xanh ở mặt trong.',
    }] });
  }
  await api(verification, 404, outsider);
  assert.deepEqual((await api('conversations', 200, outsider)).value, { items: [], nextCursor: null });
  await api(chat, 401);
  await api(chat, 404, outsider);
  await api(messages, 404, loser);
  await api(messages, 404, loser, 'POST', { text: 'Không phải người tham gia.' });
  assert.equal((await api(chat, 200, owner)).value.mode, 'readWrite');
  assert.equal((await api('conversations', 200, winner)).value.items[0].interactionId, approved.claimId);
  for (const body of [{ text: '' }, { text: ' '.repeat(3) }, { text: '😀'.repeat(2001) }, { text: 'Có\u0000NUL' }, { text: 'Chào', attachment: 'x' }]) {
    await api(messages, 400, owner, 'POST', body);
  }
  const [sendOwner, sendWinner] = await Promise.all([
    api(messages, 201, owner, 'POST', { text: 'Bạn có thể đến thư viện lúc 15 giờ không?' }),
    api(messages, 201, winner, 'POST', { text: 'Mình sẽ đến lúc 15 giờ.' }),
  ]);
  for (const [sender, counterpart, { value, location }] of [[owner, winner, sendOwner], [winner, owner, sendWinner]]) {
    assert.equal(value.senderId, sender.accountId);
    assert.equal(location, '/api/v1/' + messages + '/' + value.messageId);
    assert.deepEqual((await api(location.slice('/api/v1/'.length), 200, counterpart)).value, value);
    await api(location.slice('/api/v1/'.length), 404, outsider);
  }
  const reportPath = messages + '/' + sendOwner.value.messageId + '/reports';
  await api(reportPath, 404, outsider, 'POST', { reason: 'spam' });
  await api(reportPath, 400, winner, 'POST', { reason: 'unsupported' });
  const receipt = await api(reportPath, 201, winner, 'POST', { reason: 'spam' });
  const receiptPath = receipt.location.slice('/api/v1/'.length);
  assert.deepEqual((await api(receiptPath, 200, winner)).value, receipt.value);
  await api(receiptPath, 404, owner);
  const freshWinner = await login(winnerAccount);
  const { value: current } = await api(messages + '?limit=1', 200, freshWinner);
  assert.ok(current.nextCursor);
  const messageCursorQuery = '?limit=1&cursor=' + encodeURIComponent(current.nextCursor);
  const { value: earlier } = await api(messages + messageCursorQuery, 200, freshWinner);
  assert.equal(earlier.nextCursor, null);
  const expected = [sendOwner.value, sendWinner.value].sort((a, b) =>
    b.sentAt.localeCompare(a.sentAt) || b.messageId.localeCompare(a.messageId));
  assert.deepEqual([...current.items, ...earlier.items], expected);
  await api(messages + messageCursorQuery, 400, owner);

  await sql("UPDATE public.identity_accounts SET moderation_until = clock_timestamp() + interval '1 hour' " +
    "WHERE account_id = '" + winnerAccount.id + "'");
  await api(messages, 403, freshWinner);
  await api(messages, 403, freshWinner, 'POST', { text: 'Tài khoản bị khóa.' });
  await sql("UPDATE public.identity_accounts SET moderation_until = NULL WHERE account_id = '" + winnerAccount.id + "'");
  for (const status of ['closed', 'returned']) {
    await sql("UPDATE public.posts SET status = '" + status + "' WHERE post_id = '" + post.id + "'");
    assert.equal((await api(chat, 200, owner)).value.mode, 'readOnly');
    assert.deepEqual((await api(messages, 200, freshWinner)).value.items, expected);
    await api(messages, 409, owner, 'POST', { text: 'Hội thoại chỉ đọc.' });
  }
  const outboxIds = [firstClaim.claimId, secondClaim.claimId, rejectedClaim.claimId, ...expected.map(item => item.messageId)];
  const values = outboxIds.map(escapeLiteral).join(',');
  const count = await sql('SELECT (SELECT count(*) FROM public.activity_notification_outbox WHERE resource_id IN (' +
    values + ')) + (SELECT count(*) FROM public.message_notifications WHERE message_id IN (' + values + '))');
  assert.equal(String(count), '8');
  await sql("UPDATE public.posts SET chat_read_only_since = clock_timestamp() - interval '13 months' WHERE post_id = '" + post.id + "'");
  assert.deepEqual((await api(messages, 200, owner)).value, { items: [], nextCursor: null });
  await api(messages + '/' + sendOwner.value.messageId, 404, owner);
  assert.deepEqual((await api(verification, 200, owner)).value,
    { viewerRole: 'postAuthor', state: 'expired', pairs: [] });
  await api(reportPath, 404, winner, 'POST', { reason: 'spam' });
  const lost = randomUUID();
  const response = randomUUID();
  await sql(`BEGIN;
    INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
      occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url)
    VALUES ('${lost}', 'lost', 'Bài mất tổng hợp', 'Ví bị mất ở thư viện.', 'accessories', 'vnu-xuan-thuy',
      now(), now(), 'open', 'visible', 'Người đăng thử nghiệm', '${owner.accountId}', '/posts/${lost}');
    INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
      sender_account_id, status, author_readable)
    VALUES ('response', '${response}', '${lost}', 'lost', '${winner.accountId}', 'pending', true);
    INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
    VALUES ('${response}', '${lost}', 'Đã tìm được ví.', now(), now());
    COMMIT;`);
  const decisionPath = 'posts/' + lost + '/finder-responses/' + response + '/decisions';
  await api(decisionPath, 404, winner, 'POST', { decision: 'accept' });
  const accepted = await api(decisionPath, 200, owner, 'POST', { decision: 'accept' });
  assert.equal(accepted.value.status, 'accepted');
  await api(decisionPath, 409, owner, 'POST', { decision: 'accept' });
  const lostChat = 'conversations/' + accepted.value.conversationId;
  assert.equal((await api(lostChat, 200, winner)).value.interactionType, 'finderResponse');
  assert.deepEqual((await api(lostChat + '/verification', 200, winner)).value,
    { viewerRole: null, state: 'notApplicable', pairs: [] });
  await api(lostChat, 404, outsider);
  const { value: lostMessage } = await api(lostChat + '/messages', 201, owner, 'POST', { text: 'Hẹn trả ví.' });
  let delivered = false;
  for (let attempt = 0; attempt < 20 && !delivered; attempt++) {
    const { value: inbox } = await api('me/notifications', 200, winner);
    delivered = inbox.items.some(item => item.event === 'newMessage' && item.resourceId === lostMessage.messageId);
    if (!delivered) await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.ok(delivered);
  assert.ok(!(await api('me/notifications', 200, outsider)).value.items.some(item => item.resourceId === lostMessage.messageId));
  for (const text of ['😀', '😀'.repeat(2000)]) {
    const { value } = await api(lostChat + '/messages', 201, owner, 'POST', { text });
    assert.equal(value.text, text);
  }
  await checkReturns(owner, first, outsider);
  console.log('UC19 verification, report receipts, accepted Lost response, Unicode limits and Worker delivery checks passed.');
  console.log('UC15, UC16, UC19 Found claim decision, membership, persistence, cursor and closure checks passed.');
}

if (admin) await admin.connect();
try {
  await run();
} finally {
  if (admin) await admin.end();
}
