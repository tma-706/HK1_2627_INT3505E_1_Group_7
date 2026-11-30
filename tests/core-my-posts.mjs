import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'campus-uc08';
const fixturePassword = 'uc08-synthetic-valid-password';
const runId = 'uc08-' + randomUUID();

function sql(statement) {
  return execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

async function api(path, status, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(gateway + '/api/v1/' + path, {
    method, signal: AbortSignal.timeout(12_000),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  });
  assert.equal(response.status, status, `${method} ${path.split('?')[0]}`);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (status === 401) assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  if (status === 204 || status === 202) return;
  if (status >= 400) assert.match(response.headers.get('content-type'), /^application\/problem\+json/);
  return response.json();
}

function login(email) {
  return api('auth/sessions', 200, { body: { email, password: fixturePassword } });
}

async function createAccount(suffix) {
  const email = `${runId}-${suffix}@example.test`;
  await api('accounts', 202, { body: { email, password: fixturePassword } });
  for (let attempts = 0; attempts < 45; attempts++) {
    const queue = await (await fetch(mailbox + '/api/v1/messages?limit=100')).json();
    const match = queue.messages.find(message =>
      message.Subject === 'Xác thực email Campus Lost & Found' && message.To.some(to => to.Address === email));
    if (match) {
      const message = await (await fetch(mailbox + '/api/v1/message/' + encodeURIComponent(match.ID))).json();
      const token = message.Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
      assert.ok(token);
      await api('email-verifications', 204, { body: { token } });
      return { ...await login(email), email };
    }
    await delay(350);
  }
  assert.fail('Verification email did not arrive');
}

const [author, other, empty] = await Promise.all(['a', 'b', 'empty'].map(createAccount));
const asAuthor = { token: author.accessToken };
const asOther = { token: other.accessToken };
const found = runId + '-found';
const foundSecond = runId + '-found-second';
const lost = runId + '-lost';
const otherPost = runId + '-other';
const historyPath = id => 'me/posts/' + id + '/interaction-history';
const byCursor = (path, cursor) => path + (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor);
const emptyPage = { items: [], nextCursor: null };

sql(`
  BEGIN;
  INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at,
    published_at, status, visibility, author_display_name, share_url, custody, author_account_id, private_note)
  VALUES
    ('${found}', 'found', 'UC08 Ví tổng hợp', 'Bài tổng hợp cho kiểm thử đọc chính chủ.', 'wallet', 'library',
      '2026-11-27T05:00:00Z', '2026-11-29T05:00:00Z', 'open', 'hidden', 'Fixture A', 'https://example.test/found',
      'heldByFinder', '${author.accountId}', 'Ghi chú riêng mẫu'),
    ('${foundSecond}', 'found', 'UC08 Bài nhặt khác', 'Bài tổng hợp cho kiểm thử đọc chính chủ.', 'wallet', 'library',
      '2026-11-27T05:00:00Z', '2026-11-28T05:00:00Z', 'pendingReturnConfirmation', 'hidden', 'Fixture A',
      'https://example.test/found-second', 'handedToAuthorities', '${author.accountId}', NULL),
    ('${lost}', 'lost', 'UC08 Bình nước mẫu', 'Bài tổng hợp cho kiểm thử đọc chính chủ.', 'bottle', 'library',
      '2026-11-27T05:00:00Z', '2026-11-29T06:00:00Z', 'returned', 'removed', 'Fixture A', 'https://example.test/lost',
      NULL, '${author.accountId}', NULL),
    ('${otherPost}', 'lost', 'UC08 Bài của tài khoản khác', 'Bài tổng hợp cho kiểm thử quyền sở hữu.', 'bottle', 'library',
      '2026-11-27T05:00:00Z', '2026-11-29T06:00:00Z', 'closed', 'hidden', 'Fixture B', 'https://example.test/other',
      NULL, '${other.accountId}', NULL);
  INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at,
    published_at, status, visibility, author_display_name, share_url, author_account_id)
  SELECT '${runId}-batch-' || lpad(i::text, 4, '0'), 'lost', 'UC08 Mục ' || i,
    'Bài tổng hợp cho kiểm thử phân trang.', 'bottle', 'library', '2026-11-27T05:00:00Z',
    '2026-11-28T05:00:00Z', 'closed', 'visible', 'Fixture A', 'https://example.test/batch', '${author.accountId}'
  FROM generate_series(1, 1000) i;
  INSERT INTO public.post_interactions
    (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
  VALUES
    ('claim', '${runId}-pending', '${found}', 'found', '${other.accountId}', 'pending', true),
    ('claim', '${runId}-pending-second', '${found}', 'found', '${empty.accountId}', 'pending', true),
    ('claim', '${runId}-secret', '${found}', 'found', '${other.accountId}', 'pending', false),
    ('claim', '${runId}-reviewed', '${found}', 'found', '${other.accountId}', 'rejected', true),
    ('claim', '${runId}-other', '${foundSecond}', 'found', '${other.accountId}', 'pending', true),
    ('response', '${runId}-response', '${lost}', 'lost', '${other.accountId}', 'pending', true);
  INSERT INTO public.post_interaction_events
    (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
  VALUES
    ('${runId}-event-1', 'claim', '${runId}-pending', '${found}', 'claimSubmitted', '2026-11-29T06:00:00.005Z'),
    ('${runId}-event-2', 'claim', '${runId}-reviewed', '${found}', 'claimReviewed', '2026-11-29T06:00:00.005Z'),
    ('${runId}-event-3', 'claim', '${runId}-secret', '${found}', 'claimSubmitted', '2026-11-29T07:00:00Z'),
    ('${runId}-event-4', 'claim', '${runId}-other', '${foundSecond}', 'claimSubmitted', '2026-11-29T06:00:00Z');
  COMMIT;
`);

for (const path of ['me/posts', 'me/posts/' + found, historyPath(found)]) await api(path, 401);
assert.deepEqual(await api('me/posts', 200, { token: empty.accessToken }), emptyPage);

const all = await api('me/posts', 200, asAuthor);
assert.equal(all.items.length, 20);
assert.deepEqual(all.items.slice(0, 2).map(post => post.postId), [lost, found]);
const foundPage = await api('me/posts?type=found', 200, asAuthor);
assert.deepEqual(foundPage.items.map(post => [post.postId, post.status, post.visibility]), [
  [found, 'open', 'hidden'], [foundSecond, 'pendingReturnConfirmation', 'hidden'],
]);
assert.equal(foundPage.nextCursor, null);
assert.equal(foundPage.items[0].newClaimCount, 2);
assert.equal(foundPage.items[0].newResponseCount, 0);
assert.ok(!('privateNote' in foundPage.items[0]));
const foundDetail = await api('me/posts/' + found, 200, asAuthor);
assert.equal(foundDetail.privateNote, 'Ghi chú riêng mẫu');
assert.equal(foundDetail.newClaimCount, 2);
assert.equal(foundDetail.newResponseCount, 0);
assert.equal(foundDetail.custody, 'heldByFinder');
assert.equal(foundDetail.acceptedInteractionId, null);
assert.deepEqual(foundDetail.photos, []);
const lostDetail = await api('me/posts/' + lost, 200, asAuthor);
assert.equal(lostDetail.visibility, 'removed');
assert.equal(lostDetail.status, 'returned');
assert.equal(lostDetail.newClaimCount, 0);
assert.equal(lostDetail.newResponseCount, 1);
assert.ok(!('privateNote' in lostDetail) && !('custody' in lostDetail));

const history = await api(historyPath(found) + '?limit=1', 200, asAuthor);
assert.ok(history.nextCursor);
assert.deepEqual(history.items, [{
  eventId: runId + '-event-2', interactionId: runId + '-reviewed', type: 'claimReviewed',
  occurredAt: '2026-11-29T06:00:00.005Z',
}]);
const nextHistory = await api(byCursor(historyPath(found) + '?limit=1', history.nextCursor), 200, asAuthor);
assert.equal(nextHistory.nextCursor, null);
assert.deepEqual(nextHistory.items.map(event => event.eventId), [runId + '-event-1']);
assert.deepEqual(await api(historyPath(lost), 200, asAuthor), emptyPage);

for (const options of ['', '?cursor=out-of-context']) {
  assert.deepEqual(
    await api(historyPath(found) + options, 404, asOther),
    await api(historyPath('missing-post') + options, 404, asOther),
  );
}
const concealed = await api('me/posts/' + found, 404, asOther);
assert.equal(concealed.code, 'RESOURCE_NOT_FOUND');
assert.deepEqual(concealed, await api('me/posts/missing-post', 404, asOther));
assert.equal((await api(byCursor(historyPath(foundSecond) + '?limit=1', history.nextCursor), 400, asAuthor)).code,
  'INVALID_REQUEST');
await api(byCursor('me/posts?limit=1', history.nextCursor), 400, asAuthor);
await api(byCursor('me/posts?type=found', all.nextCursor), 400, asAuthor);
await api(byCursor('me/posts', all.nextCursor), 400, asOther);
for (const query of ['limit=51', 'limit=0', 'limit=1.2', 'limit=1&limit=2', 'type=invalid', 'cursor=']) {
  await api('me/posts?' + query, 400, asAuthor);
}

let cursor = null;
const seen = [];
const lostPages = 'me/posts?type=lost&limit=50';
do {
  const page = await api(cursor ? byCursor(lostPages, cursor) : lostPages, 200, asAuthor);
  if (!seen.length) assert.equal(page.items.length, 50);
  seen.push(...page.items.map(post => post.postId));
  cursor = page.nextCursor;
} while (cursor && seen.length <= 1001);
assert.deepEqual(seen, [lost, ...Array.from({ length: 1000 }, (_, i) =>
  runId + '-batch-' + String(1000 - i).padStart(4, '0'))]);

const nextSession = await login(author.email);
const second = { token: nextSession.accessToken };
assert.equal((await api('me/posts/' + found, 200, second)).newClaimCount, 2);
sql(`UPDATE public.post_interactions SET status = 'pending' WHERE interaction_id = '${runId}-pending';`);
assert.equal((await api('me/posts/' + found, 200, second)).newClaimCount, 2);
sql(`BEGIN;
  UPDATE public.post_interactions SET status = 'approved' WHERE interaction_id = '${runId}-pending';
  UPDATE public.post_interactions SET status = 'superseded' WHERE interaction_id = '${runId}-pending-second';
  COMMIT;`);
const approved = await api('me/posts/' + found, 200, second);
assert.equal(approved.newClaimCount, 0);
assert.equal(approved.acceptedInteractionId, runId + '-pending');
sql(`UPDATE public.post_interactions SET author_readable = false WHERE interaction_id = '${runId}-pending';`);
assert.deepEqual(await api(byCursor(historyPath(found) + '?limit=1', history.nextCursor), 200, second), emptyPage);

sql(`UPDATE public.identity_accounts SET moderation_until = now() + interval '1 day' WHERE account_id = '${author.accountId}';`);
assert.equal((await api(byCursor('me/posts', all.nextCursor), 403, asAuthor)).code, 'FORBIDDEN');
const digest = createHash('sha256').update(nextSession.accessToken).digest('hex');
sql(`UPDATE public.identity_accounts SET moderation_until = NULL WHERE account_id = '${author.accountId}';
  UPDATE public.identity_sessions
    SET issued_at = now() - interval '8 hours 1 second', expires_at = now() - interval '1 second'
    WHERE token_digest = decode('${digest}', 'hex');`);
await api(historyPath(found), 401, second);
await api('auth/sessions/current', 204, { ...asAuthor, method: 'DELETE' });
assert.equal((await api('me/posts', 401, asAuthor)).code, 'SESSION_INVALID');

console.log('UC08 Core passed through HTTPS: owner-only reads, status/count/history projection, pagination of 1,001 posts, and session/error handling.');
if (process.env.LF_UC08_MOBILE_FIXTURE === '1') {
  console.log('Synthetic device login email: ' + author.email);
}
