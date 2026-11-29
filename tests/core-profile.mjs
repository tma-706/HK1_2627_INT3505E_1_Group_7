import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025';
const dockerProject = process.env.COMPOSE_PROJECT_NAME ?? 'uc04-verification';
const sharp = createRequire(new URL('../apps/core/package.json', import.meta.url))('sharp');
const password = 'fixture-original-password-041';
const nextPassword = 'fixture-replacement-password-042';

function sql(statement) {
  return execFileSync('docker', ['exec', '-i', `${dockerProject}-db-1`, 'psql', '-XAtq',
    '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

async function api(path, expected, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${gateway}/api/v1/${path}`, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  assert.equal(res.status, expected, `${method} ${path.split('/').slice(0, 2).join('/')}`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  if (expected === 401 && path !== 'auth/sessions') assert.equal(res.headers.get('www-authenticate'), 'Bearer');
  return res;
}

async function message(email, subject) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const { messages } = await (await fetch(`${mailbox}/api/v1/messages?limit=100`)).json();
    const match = messages.find(m => m.Subject === subject && m.To.some(to => to.Address === email));
    if (match) return (await fetch(`${mailbox}/api/v1/message/${encodeURIComponent(match.ID)}`)).json();
    await delay(400);
  }
  assert.fail('Expected email did not arrive');
}

async function issue(email, pass = password) {
  return (await api('auth/sessions', 200, { method: 'POST', body: { email, password: pass } })).json();
}
async function newAccount() {
  const email = `uc04-${randomUUID()}@example.test`;
  await api('accounts', 202, { method: 'POST', body: { email, password } });
  const mail = await message(email, 'Xác thực email Campus Lost & Found');
  const token = mail.Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
  assert.ok(token);
  await api('email-verifications', 204, { method: 'POST', body: { token } });
  const session = await issue(email);
  return { ...session, email };
}

async function profile(token) {
  return (await api('me/profile', 200, { token })).json();
}
function patch(token, body, status = 200) {
  return api('me/profile', status, { method: 'PATCH', token, body });
}
function change(token, current, next, status) {
  return api('me/password', status, { method: 'PUT', token, body: { currentPassword: current, newPassword: next } });
}

async function prepare(token, bytes, contentType, expected) {
  const body = { purpose: 'avatar', sizeBytes: bytes.length, contentType,
    sha256: createHash('sha256').update(bytes).digest('hex') };
  const headers = { 'Idempotency-Key': randomUUID() };
  const grant = await (await api('me/uploads', 201, { method: 'POST', body, token, headers })).json();
  assert.deepEqual(await (await api('me/uploads', 201, { method: 'POST', body, token, headers })).json(), grant);
  const parts = new FormData();
  for (const [key, value] of Object.entries(grant.formFields)) parts.append(key, value);
  parts.append('file', new Blob([bytes], { type: contentType }), 'fixture');
  const uploaded = await fetch(grant.uploadUrl, { method: 'POST', body: parts, signal: AbortSignal.timeout(10_000) });
  assert.ok(uploaded.ok, `Direct upload returned HTTP ${uploaded.status}`);
  const version = uploaded.headers.get('x-amz-version-id');
  const confirmation = { method: 'POST', body: version ? { objectVersion: version } : {}, token };
  await api(`uploads/${grant.uploadId}/confirmations`, 202, confirmation);
  await api(`uploads/${grant.uploadId}/confirmations`, 200, confirmation);
  for (let attempt = 0; attempt < 40; attempt++) {
    const state = await (await api(`uploads/${grant.uploadId}`, 200, { token })).json();
    if (state.status === expected) return grant.uploadId;
    assert.equal(state.status, 'processing');
    await delay(250);
  }
  assert.fail('Avatar worker did not reach expected state');
}

const [owner, other] = await Promise.all([newAccount(), newAccount()]);
const token = owner.accessToken;
const second = (await issue(owner.email)).accessToken;
await api('me/profile', 401);
assert.deepEqual(await profile(token), { accountId: owner.accountId, email: owner.email, displayName: 'Thành viên', avatarUrl: null });
assert.equal((await profile(other.accessToken)).accountId, other.accountId);
await patch(token, { email: other.email }, 400);
for (const [displayName, code] of [['A', 400], ['  ', 400], ['AB', 200], ['Á'.repeat(50), 200],
  ['Á'.repeat(51), 400], ['name@example.test', 400], ['090 123 4567', 400], ['012345678901', 400], ['https://example.test', 400]]) {
  await patch(token, { displayName }, code);
}
const samples = sharp({ create: { width: 32, height: 24, channels: 3, background: '#245097' } });
const source = await samples.clone().jpeg().withExif({ IFD0: { Artist: 'Private fixture' },
  IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '21/1 0/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '105/1 0/1 0/1' } }).toBuffer();
assert.ok((await sharp(source).metadata()).exif);
const upload = await prepare(token, source, 'image/jpeg', 'ready');
await api(`uploads/${upload}`, 404, { token: other.accessToken });
await patch(other.accessToken, { avatarUploadId: upload }, 404);
const invalid = await prepare(token, Buffer.from('Fixture bytes without an image'), 'image/webp', 'rejected');
const before = await profile(token);
await patch(token, { avatarUploadId: invalid, displayName: 'Tên không được lưu' }, 409);
assert.deepEqual(await profile(token), before);
const updated = await (await patch(token, { displayName: 'Mai Anh', avatarUploadId: upload })).json();
assert.ok(updated.avatarUrl.startsWith(gateway + '/api/v1/avatars/'));
const published = await fetch(updated.avatarUrl);
assert.equal(published.status, 200);
assert.equal(published.headers.get('content-type'), 'image/webp');
assert.equal(published.headers.get('x-content-type-options'), 'nosniff');
assert.equal((await sharp(Buffer.from(await published.arrayBuffer())).metadata()).exif, undefined);
const post = `profile-fixture-${randomUUID()}`;
const description = `Profile synthetic fixture ${post}`;
sql(`INSERT INTO public.posts (post_id,type,title,description,category_id,area_id,occurred_at,published_at,
  status,visibility,author_display_name,share_url,author_account_id)
  VALUES ('${post}','lost','Profile fixture','${description}','wallets','gym',now(),now(),
  'open','visible','Fixture','https://example.test/profiles','${owner.accountId}');`);
try {
  const { author } = await (await api(`posts/${post}`, 200)).json();
  assert.deepEqual(author, { displayName: 'Mai Anh', avatarUrl: updated.avatarUrl });
  const { items } = await (await api(`posts?q=${encodeURIComponent(description)}`, 200)).json();
  assert.deepEqual(items.map(({ postId, author }) => ({ postId, author })), [{ postId: post, author }]);
} finally {
  sql(`DELETE FROM public.posts WHERE post_id = '${post}';`);
}
await patch(token, { avatarUploadId: null });
assert.equal((await fetch(updated.avatarUrl)).status, 404);
const replacement = await prepare(token, await samples.clone().png().toBuffer(), 'image/png', 'ready');
await prepare(token, await samples.clone().webp().toBuffer(), 'image/webp', 'ready');
await Promise.all([patch(token, { displayName: 'Lan Anh' }), patch(second, { avatarUploadId: replacement })]);
const current = await profile(token);
assert.equal(current.displayName, 'Lan Anh');
assert.ok(current.avatarUrl);
sql(`UPDATE public.identity_accounts SET role='admin' WHERE account_id='${other.accountId}';`);
await api('admin/accounts', 403, { token: other.accessToken });
sql(`INSERT INTO public.account_lookup_permissions VALUES ('${other.accountId}');`);
const lookup = await (await api(`admin/accounts?q=${encodeURIComponent(owner.email)}`, 200, { token: other.accessToken })).json();
assert.equal(lookup.items[0].accountId, owner.accountId);
assert.equal(sql(`SELECT count(*) FROM public.profile_audit WHERE actor_id='${other.accountId}' AND action='admin_accounts_read';`), '1');
await change(token, password, password, 422);
for (let i = 0; i < 4; i++) await change(token, 'not-the-original', nextPassword, 422);
const limit = await change(second, 'not-the-original', nextPassword, 429);
assert.equal(limit.headers.get('retry-after'), '900');
await change(token, password, nextPassword, 429);
await patch(token, { displayName: 'Lan Mới' });
sql(`UPDATE public.password_change_windows SET locked_until = now() WHERE account_id = '${owner.accountId}';`);
await change(token, password, nextPassword, 204);
await api('me/profile', 401, { token: second });
await profile(token);
await api('auth/sessions', 401, { method: 'POST', body: { email: owner.email, password } });
await issue(owner.email, nextPassword);
const notice = await message(owner.email, 'Mật khẩu của bạn đã được đổi');
assert.ok(!notice.Text.includes(password) && !notice.Text.includes(nextPassword));
assert.equal(sql(`SELECT count(*) FROM public.profile_audit WHERE actor_id='${owner.accountId}' AND action='password_changed';`), '1');
console.log('UC04 gateway checks passed for ownership, uploads, profile transactions, feed, account lookup audit, password lock, sessions and email.');
