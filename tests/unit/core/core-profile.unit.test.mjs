import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerAvatarUploads, registerPublicAvatars } from '../../../apps/core/dist/modules/profile/media.js';
import { registerProfile } from '../../../apps/core/dist/modules/profile/routes.js';
import { resendDelivery } from '../../../apps/core/dist/modules/identity/email-jobs.js';
import { createAvatarCleanup, createAvatarWorker, createPasswordChangeMailer } from '../../../apps/core/dist/modules/profile/worker.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const origin = 'https://example.test';
const token = 'a'.repeat(43);
const headers = { authorization: 'Bearer ' + token };
const accountId = 'member-1';
const targetId = '10000000-1000-4000-8000-100000000000';
const identity = (db, role = 'member') => ({ async withSession(value, _write, action) {
  assert.equal(value, token);
  return { status: 'allowed', value: await action(db, { account_id: accountId, role }, {}, at) };
} });

test('profile update rejects blank, long and contact-like display names before accessing the database', async t => {
  const db = scriptedDb();
  const app = Fastify();
  t.after(() => app.close());
  await registerProfile(app, identity(db), origin, 'fixture-secret');
  for (const displayName of [' ', 'X'.repeat(51), 'user@example.test', 'https://example.test', '0123456789']) {
    const result = await app.inject({ method: 'PATCH', url: '/api/v1/me/profile', headers, payload: { displayName } });
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.json().errors.map(({ field, code }) => [field, code]), [['displayName', 'INVALID_DISPLAY_NAME']]);
  }
  db.assertDone();
});

test('admin account lookup signs its cursor and rejects reuse with a different filter', async t => {
  const access = { sql: /FROM public.account_lookup_permissions/, rows: [{}] };
  const db = scriptedDb(access,
    { sql: /FROM public.identity_accounts a LEFT JOIN/, rows: [{ accountId: targetId }, { accountId: 'next' }] },
    { sql: /INSERT INTO public.profile_audit.*admin_accounts_read/, check: args => assert.deepEqual(args.slice(1), [accountId, at]) },
    access, access,
    { sql: /FROM public.identity_accounts a LEFT JOIN/,
      check: args => assert.deepEqual(args, ['one', null, at, targetId, 2]) },
    { sql: /INSERT INTO public.profile_audit.*admin_accounts_read/ });
  const app = Fastify();
  t.after(() => app.close());
  await registerProfile(app, identity(db, 'admin'), origin, 'fixture-secret');
  const result = await app.inject({ url: '/api/v1/admin/accounts?q=one&limit=1', headers });
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().items.length, 1);
  const cursor = result.json().nextCursor;
  assert.match(cursor, new RegExp('^' + targetId + '\\.[\\w-]{43}$'));
  const wrong = await app.inject({ url: '/api/v1/admin/accounts?q=other&limit=1&cursor=' + encodeURIComponent(cursor), headers });
  assert.equal(wrong.statusCode, 400);
  const next = await app.inject({ url: '/api/v1/admin/accounts?q=one&limit=1&cursor=' + encodeURIComponent(cursor), headers });
  assert.equal(next.statusCode, 200, next.body);
  assert.deepEqual(next.json(), { items: [], nextCursor: null });
  db.assertDone();
});

test('avatar status is scoped to the owner and reports a pending upload at its expiry as expired', async t => {
  const db = scriptedDb({ sql: /FROM public.profile_uploads WHERE account_id = \$1 AND upload_id = \$2/,
    check: args => assert.deepEqual(args, [accountId, targetId]),
    rows: [{ upload_id: targetId, status: 'pendingUpload', confirmation_expires_at: at, failure_code: null }] });
  const app = Fastify();
  t.after(() => app.close());
  await registerAvatarUploads(app, identity(db), {});
  const result = await app.inject({ url: '/api/v1/uploads/' + targetId, headers });
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.json(), { uploadId: targetId, status: 'expired', updatedAt: at.toISOString(),
    failureCode: null, redactionMode: null, previewUrl: null });
  db.assertDone();
});

test('avatar worker rejects a missing verified source and completes only its own lease', async () => {
  let lease;
  const job = { upload_id: targetId, lease_id: 'fixture', attempts: 0, source_version: 'v1', content_type: 'image/png' };
  const db = scriptedDb(
    { sql: /WITH due .*FOR UPDATE SKIP LOCKED/, check: ([id]) => { lease = id; }, rows: [job] },
    { sql: /SET attempts = attempts \+ 1/, check: args => assert.deepEqual(args, [targetId, lease]) },
    { sql: /WHERE upload_id = \$1 AND lease_id = \$2/, check: args =>
      assert.deepEqual(args, [targetId, lease, 'rejected', 'CHECKSUM_MISMATCH', null]) });
  const storage = { async readSource(image, version) {
    assert.deepEqual([image.object_key, version], ['uploads/profile/' + targetId, 'v1']);
    return null;
  }, writeAvatar: () => assert.fail('Rejected upload has no rendition') };
  assert.equal(await createAvatarWorker(db, storage)(), 'rejected');
  db.assertDone();
});

test('avatar cleanup skips attached renditions and cleans only an eligible upload', async () => {
  assert.throws(() => createAvatarCleanup(null, null, 0), /Invalid local avatar retention/);
  for (const attached of [false, true]) {
    const db = scriptedDb({ sql: /^BEGIN$/ },
      { sql: /FROM public.profile_uploads p.*FOR UPDATE SKIP LOCKED/, check: args => assert.deepEqual(args, [24]),
        rows: [{ upload_id: targetId, rendition_key: 'renditions/avatar/target.webp' }] },
      { sql: /SELECT 1 FROM public.attached_avatar_renditions/, rowCount: attached ? 1 : 0 },
      ...(!attached ? [{ sql: /SET status = CASE/ }] : []), { sql: /^COMMIT$/ },
      ...(!attached ? [{ sql: /SET cleaned_at = now\(\)/, check: args => assert.deepEqual(args, [targetId]) }] : []));
    const removed = [];
    const storage = { async removeVersions(...args) { removed.push(args); } };
    assert.equal(await createAvatarCleanup(db, storage, 24)(), attached ? 'idle' : 'expired');
    assert.deepEqual(removed, attached ? [] : [
      ['uploads/profile/' + targetId, true], ['renditions/avatar/' + targetId + '/', false],
    ]);
    db.assertDone();
  }
});

test('avatar upload issues a scoped grant and confirms the version for the owner', async t => {
  const expires = new Date('2099-01-01T00:00:00Z');
  const sha256 = 'b'.repeat(64);
  const upload = { upload_id: targetId, status: 'pendingUpload', content_type: 'image/png',
    size_bytes: 20, sha256, form_fields: { fixture: 'grant' }, upload_expires_at: expires,
    confirmation_expires_at: expires, updated_at: at };
  const db = scriptedDb(
    { sql: /FROM public.profile_uploads WHERE account_id = \$1 AND idempotency_key = \$2/ },
    { sql: /INSERT INTO public.profile_uploads/, rows: [upload] },
    { sql: /FROM public.profile_uploads WHERE account_id = \$1 AND upload_id = \$2 FOR UPDATE/, rows: [upload] },
    { sql: /UPDATE public.profile_uploads SET source_version = \$2, status = 'processing'/,
      check: ([id, version]) => assert.deepEqual([id, version], [targetId, 'v1']),
      rows: [{ ...upload, status: 'processing' }] },
  );
  const service = { async withSession(value, _write, call) {
    assert.equal(value, token);
    return { status: 'allowed', value: await call(db, { account_id: accountId }, { expires_at: expires }, at) };
  } };
  const storage = {
    uploadEndpoint: origin + '/upload',
    upload: async (image, until) => {
      assert.deepEqual([image.content_type, image.size_bytes, image.sha256, until], ['image/png', 20, sha256, expires]);
      return { fields: upload.form_fields, expiration: expires };
    },
    confirmVersion: async (image, claimed) => {
      assert.deepEqual([image.object_key, claimed], ['uploads/profile/' + targetId, 'v1']);
      return 'v1';
    },
  };
  const app = Fastify();
  t.after(() => app.close());
  await registerAvatarUploads(app, service, storage);
  const grant = await app.inject({ method: 'POST', url: '/api/v1/me/uploads',
    headers: { ...headers, 'idempotency-key': 'fixture' },
    payload: { purpose: 'avatar', contentType: 'image/png', sizeBytes: 20, sha256 } });
  assert.equal(grant.statusCode, 201, grant.body);
  assert.deepEqual(grant.json().formFields, upload.form_fields);
  const confirm = await app.inject({ method: 'POST', url: grant.headers.location + '/confirmations',
    headers, payload: { objectVersion: 'v1' } });
  assert.equal(confirm.statusCode, 202, confirm.body);
  assert.equal(confirm.json().status, 'processing');
  db.assertDone();
});

test('public avatar reads recheck attachment before returning rendition bytes', async t => {
  const key = { sql: /FROM public.attached_avatar_renditions WHERE avatar_public_id/,
    check: args => assert.deepEqual(args, [targetId]) };
  const db = scriptedDb(
    { ...key, rows: [{ rendition_key: 'ready' }] }, { ...key, rows: [{ rendition_key: 'ready' }] },
    { ...key, rows: [{ rendition_key: 'old' }] }, { ...key, rows: [{ rendition_key: 'new' }] },
    { ...key, rows: [{ rendition_key: 'missing' }] }, { ...key, rows: [{ rendition_key: 'missing' }] },
    { ...key, error: new Error('Synthetic database failure') },
  );
  const app = Fastify();
  t.after(() => app.close());
  registerPublicAvatars(app, db, { async readAvatar(key) {
    return key === 'missing' ? null : Buffer.from(key);
  } });
  const url = '/api/v1/avatars/' + targetId;
  const ok = await app.inject({ url });
  assert.equal(ok.body, 'ready');
  assert.equal(ok.headers['content-type'], 'image/webp');
  for (const expected of [404, 503, 503]) assert.equal((await app.inject({ url })).statusCode, expected);
  db.assertDone();
});

test('profile update stores a valid display name and writes an audit entry', async t => {
  const previous = { display_name: 'Tên cũ', avatar_upload_id: null, avatar_public_id: null };
  const db = scriptedDb(
    { sql: /FROM public.personal_profiles WHERE account_id/, rows: [previous] },
    { sql: /INSERT INTO public.personal_profiles/, check: args => assert.deepEqual(args, [accountId, 'Tên mới', null, null]),
      rows: [{ ...previous, display_name: 'Tên mới' }] },
    { sql: /INSERT INTO public.profile_audit.*profile_updated/,
      check: args => assert.deepEqual(args.slice(1), [accountId, at]) },
    { sql: /FROM public.personal_profiles WHERE account_id/, rows: [{ ...previous, display_name: 'Tên mới' }] },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerProfile(app, identity(db), origin, 'fixture-secret');
  const url = '/api/v1/me/profile';
  const update = await app.inject({ method: 'PATCH', url, headers, payload: { displayName: 'Tên mới' } });
  assert.equal(update.statusCode, 200, update.body);
  assert.equal(update.json().displayName, 'Tên mới');
  const current = await app.inject({ url, headers });
  assert.equal(current.json().displayName, 'Tên mới');
  db.assertDone();
});

test('profile password route maps service outcomes to status and retry headers', async t => {
  const app = Fastify();
  t.after(() => app.close());
  let outcome;
  await registerProfile(app, {
    async changePassword(value, current, next) {
      assert.deepEqual([value, current, next], [token, 'previous', 'new valid password']);
      return outcome;
    },
  }, origin, 'fixture-secret');
  const put = payload => app.inject({ method: 'PUT', url: '/api/v1/me/password', headers, payload });
  assert.equal((await put({ currentPassword: '', newPassword: '' })).statusCode, 400);
  const body = { currentPassword: 'previous', newPassword: 'new valid password' };
  for (const [kind, status, field] of [['changed', 204], ['invalidSession', 401], ['locked', 429],
    ['wrongPassword', 422, 'currentPassword'], ['samePassword', 422, 'newPassword']]) {
    outcome = { status: 'allowed', value: { kind, retryAfter: 9 } };
    const response = await put(body);
    assert.equal(response.statusCode, status);
    if (field) assert.equal(response.json().errors[0].field, field);
    if (status === 429) assert.equal(response.headers['retry-after'], '9');
  }
  outcome = { status: 'forbidden' };
  assert.equal((await put(body)).statusCode, 403);
});

test('avatar worker retries transient reads, rejects invalid images and writes a valid WebP', async t => {
  const sharp = createRequire(new URL('../../../apps/core/package.json', import.meta.url))('sharp');
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } }).png().toBuffer();
  for (const [attempts, source, result, code] of [
    [1, png, 'ready', null], [1, Buffer.from('invalid'), 'rejected', 'INVALID_IMAGE'],
    [4, null, 'failed', 'PROCESSING_UNAVAILABLE'],
    [2, new Error('Synthetic store outage'), 'retry', null],
    [3, new Error('Synthetic store outage'), 'retry', 'PROCESSING_UNAVAILABLE'],
  ]) {
    const job = { upload_id: targetId, lease_id: 'lease-1', attempts, content_type: 'image/png' };
    const db = scriptedDb({ sql: /WITH due /, rows: [job] },
      ...(attempts < 4 ? [{ sql: /SET attempts = attempts \+ 1/ }] : []),
      code || result === 'ready'
        ? { sql: /SET status = \$3, failure_code = \$4/,
          check: args => assert.deepEqual(args.slice(2, 4), [code === 'PROCESSING_UNAVAILABLE' ? 'failed' : result, code]) }
        : { sql: /SET lease_id = NULL, lease_until = NULL, next_attempt_at/, check: args => assert.equal(args[2], 4) },
    );
    const run = createAvatarWorker(db, {
      async readSource() { if (source instanceof Error) throw source; return source; },
      async writeAvatar(key, data) {
        assert.match(key, /\/lease-1\.webp$/);
        assert.equal((await sharp(data).metadata()).format, 'webp');
      },
    });
    assert.equal(await run(), result);
    db.assertDone();
  }
  const idle = scriptedDb({ sql: /WITH due / });
  assert.equal(await createAvatarWorker(idle, {})(), 'idle');
  idle.assertDone();
});

test('avatar cleanup rolls back when candidate lookup fails', async () => {
  const fault = new Error('Synthetic lookup failure');
  const db = scriptedDb({ sql: /^BEGIN$/ }, { sql: /FROM public.profile_uploads p/, error: fault }, { sql: /^ROLLBACK$/ });
  await assert.rejects(createAvatarCleanup(db, {}, 24)(), error => error === fault);
  db.assertDone();
});

test('password change mailer handles idle, sent, retry and terminal delivery results', async t => {
  let mailStatus = 200;
  const mail = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const message = JSON.parse(options.body);
    assert.deepEqual(message.to, ['user@example.test']);
    assert.equal(options.headers['Idempotency-Key'], 'identity/passwordChange/fixture');
    return new Response(null, { status: mailStatus });
  });
  const reap = { sql: /WITH stale .*SET state = 'DEAD'/ };
  const claim = { sql: /WITH due .*SET state = 'SENDING'/ };
  const deliver = resendDelivery('re_fixture', 'no-reply@example.test');
  const idle = scriptedDb(reap, claim);
  assert.equal(await createPasswordChangeMailer(idle, deliver)(), 'idle');
  idle.assertDone();
  for (const [status, attempts, state, exists] of [[200, 1, 'SENT', true], [503, 2, 'PENDING', true], [503, 4, 'DEAD', false]]) {
    mailStatus = status;
    const db = scriptedDb(reap,
      { ...claim, rows: [{ event_id: 'fixture', account_id: accountId, lease_id: 'lease-1', attempts }] },
      { sql: /SELECT email_normalized FROM public.identity_accounts/,
        rows: exists ? [{ email_normalized: 'user@example.test' }] : [] },
      { sql: /SET state = \$3, lease_id = NULL/,
        check: args => assert.deepEqual(args, ['fixture', 'lease-1', state, 5 * 2 ** (attempts - 1)]) });
    assert.equal(await createPasswordChangeMailer(db, deliver)(), state);
    db.assertDone();
  }
  assert.equal(mail.mock.callCount(), 2);
});

test('profile avatar updates reject invalid and unowned IDs, then expose the public URL for an owned ready image', async t => {
  const previous = { display_name: 'Tên', avatar_upload_id: null, avatar_public_id: null };
  const read = { sql: /FROM public.personal_profiles WHERE account_id/, rows: [previous] };
  const upload = { sql: /FROM public.profile_uploads WHERE upload_id = \$1 AND account_id = \$2 FOR SHARE/ };
  let publicId;
  const db = scriptedDb(read, read, upload, read, { ...upload, rows: [{ status: 'ready' }] },
    { sql: /INSERT INTO public.personal_profiles/,
      check: ([id, name, avatar, published]) => {
        assert.deepEqual([id, name, avatar], [accountId, previous.display_name, targetId]);
        assert.match(published, /^[0-9a-f-]{36}$/);
        publicId = published;
      },
      get rows() { return [{ ...previous, avatar_upload_id: targetId, avatar_public_id: publicId }]; } },
    { sql: /INSERT INTO public.profile_audit/ },
  );
  const app = Fastify();
  t.after(() => app.close());
  await registerProfile(app, identity(db), origin, 'fixture-secret');
  const send = avatarUploadId => app.inject({ method: 'PATCH', url: '/api/v1/me/profile', headers, payload: { avatarUploadId } });
  assert.equal((await send('bad-id')).statusCode, 404);
  assert.equal((await send(targetId)).statusCode, 404);
  const saved = await send(targetId);
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().avatarUrl, origin + '/api/v1/avatars/' + publicId);
  db.assertDone();
});

test('avatar and profile handlers return problem JSON for request and dependency errors', async t => {
  for (const register of [
    app => registerProfile(app, { withSession() { throw new Error('Synthetic dependency outage'); } }, origin, 'fixture-secret'),
    app => registerAvatarUploads(app, { withSession() { throw new Error('Synthetic dependency outage'); } }, {}),
  ]) {
    const app = Fastify();
    t.after(() => app.close());
    await register(app);
    const url = app.hasRoute({ method: 'PATCH', url: '/api/v1/me/profile' }) ? '/api/v1/me/profile' : '/api/v1/me/uploads';
    const method = url.endsWith('profile') ? 'PATCH' : 'POST';
    const send = payload => app.inject({
      method, url, headers: { ...headers, 'content-type': 'application/json' }, payload,
    });
    assert.equal((await send('{')).statusCode, 400);
    assert.equal((await send('{}')).statusCode, 503);
  }
});
