import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerSupabaseMedia } from '../../../apps/core/dist/modules/media/supabase-routes.js';
import { createSupabaseMediaStorage, maxImageBytes } from '../../../apps/core/dist/modules/media/supabase-storage.js';
import { registerAvatarUploads, sourceKey } from '../../../apps/core/dist/modules/profile/media.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const bucket = 'test-bucket';
const origin = 'https://core.example.test';
const projectUrl = 'https://storage.example.test';
const key = 'sb_secret_test';
const avatarId = '10000000-1000-4000-8000-100000000000';
const bytes = Buffer.from('test-image');
const description = {
  object_key: sourceKey(avatarId),
  content_type: 'image/png',
  size_bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};

async function setup(t, beforeRegister) {
  const objects = new Map();
  const requests = [];
  const response = { bucketPublic: false, failWrite: undefined, writeThenDisconnect: false };
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    assert.equal(new URL(input).origin, projectUrl);
    assert.equal(init.headers.get('apikey'), key);
    assert.equal(init.headers.get('authorization'), null);
    assert.equal(init.redirect, 'error');
    const path = new URL(input).pathname.replace(/^\/storage\/v1/, '');
    const method = init.method ?? 'GET';
    requests.push([method, path]);
    if (path === '/bucket/' + bucket) return response.bucket?.() ?? Response.json({ public: response.bucketPublic });
    if (path === '/object/list/' + bucket) {
      const { prefix, limit, offset } = JSON.parse(init.body);
      assert.ok(prefix.endsWith('/'));
      assert.equal(offset, 0);
      if (response.list) return response.list(prefix);
      return Response.json([...objects.keys()].filter(key => key.startsWith(prefix)).slice(0, limit)
        .map(key => ({ id: key, name: key.slice(prefix.length) })));
    }
    if (method === 'DELETE' && path === '/object/' + bucket) {
      if (response.remove) return response.remove();
      for (const prefix of JSON.parse(init.body).prefixes) objects.delete(prefix);
      return Response.json([]);
    }
    if (method === 'POST' && path.startsWith('/object/' + bucket + '/')) {
      const objectKey = path.slice(('/object/' + bucket + '/').length);
      assert.equal(init.headers.get('x-upsert'), 'false');
      assert.equal(init.headers.get('cache-control'), 'private, no-store');
      if (response.failWrite) return response.failWrite();
      if (objects.has(objectKey)) {
        return Response.json({ error: 'Duplicate', statusCode: '409' }, { status: 400 });
      }
      const data = Buffer.from(await new Response(init.body).arrayBuffer());
      assert.equal(Number(init.headers.get('content-length')), data.length);
      objects.set(objectKey, { data, type: init.headers.get('content-type') });
      if (response.writeThenDisconnect) throw new TypeError('simulated connection loss after commit');
      return Response.json({ Key: bucket + '/' + objectKey });
    }
    const readPrefix = '/object/authenticated/' + bucket + '/';
    assert.ok(path.startsWith(readPrefix), path);
    if (response.read) return response.read();
    const object = objects.get(path.slice(readPrefix.length));
    return object ? new Response(object.data, { headers: { 'Content-Type': object.type } }) :
      Response.json({ statusCode: '404', error: 'not_found' }, { status: 400 });
  });
  const storage = createSupabaseMediaStorage({ origin, projectUrl, bucket, key, grantSecret: 'g'.repeat(32), uploadSeconds: 300 });
  const app = Fastify();
  t.after(() => app.close());
  beforeRegister?.(app, storage);
  app.register(scope => registerSupabaseMedia(scope, storage));
  return { app, storage, objects, requests, response };
}

function multipart(app, grant, data, options = {}) {
  const boundary = 'test-upload-boundary';
  const { type = 'image/png', extra = '', final = '--' } = options;
  const payload = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="grant"\r\n\r\n${grant}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="image.png"\r\nContent-Type: ${type}\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}${extra || final}\r\n`),
  ];
  return app.inject({
    method: 'POST', url: '/_media/upload', payload: Readable.from(payload),
    headers: { 'content-type': 'multipart/form-data; boundary=' + boundary },
  });
}

test('Core uploads a private create-only object and safely retries a write after response loss', async t => {
  const { app, storage, response, objects } = await setup(t);
  const grant = await storage.upload(description, new Date(Date.now() + 500_000));
  assert.equal(grant.url, origin + '/_media/upload');
  assert.ok(+grant.expiration <= Date.now() + 300_000);
  assert.equal(await storage.confirmVersion(description), null);
  response.writeThenDisconnect = true;
  const disconnected = await multipart(app, grant.fields.grant, bytes);
  assert.equal(disconnected.statusCode, 503, disconnected.body);
  response.writeThenDisconnect = false;

  const posted = await multipart(app, grant.fields.grant, bytes);
  assert.equal(posted.statusCode, 204, posted.body);
  const version = posted.headers['x-amz-version-id'];
  assert.match(version, /^sha256-[a-f\d]{64}$/);
  assert.equal(await storage.confirmVersion(description), version);
  assert.equal(await storage.confirmVersion(description, version), version);
  assert.equal(await storage.confirmVersion(description, 'another-version'), null);
  const other = { ...description, object_key: 'uploads/profile/another-id' };
  objects.set(other.object_key, objects.get(description.object_key));
  assert.equal(await storage.confirmVersion(other, version), null);
  assert.deepEqual(await storage.readSource(description, version), bytes);

  const changedBytes = Buffer.from(bytes);
  changedBytes[0] ^= 1;
  const wrong = await multipart(app, grant.fields.grant, changedBytes);
  assert.equal(wrong.statusCode, 422, wrong.body);
  assert.deepEqual(objects.get(description.object_key).data, bytes);
  objects.set(description.object_key, { data: changedBytes, type: description.content_type });
  assert.equal(await storage.readSource(description, version), null);
  const cannotRebind = await multipart(app, grant.fields.grant, bytes);
  assert.equal(cannotRebind.statusCode, 503, cannotRebind.body);
});

test('Supabase distinguishes missing renditions from storage errors and invalid source bytes', async t => {
  const { storage, response, objects, requests } = await setup(t);
  const rendition = 'renditions/posts/post-1/image.webp';
  const until = new Date(Date.now() + 90_000);
  response.read = () => new Response('not found', { status: 404 });
  assert.equal(await storage.readAvatar(rendition), null);
  assert.equal(await storage.preview(description, until), null);
  response.read = () => new Response('service unavailable', { status: 503 });
  await assert.rejects(storage.readAvatar(rendition), /storage read failed/);
  response.read = undefined;

  objects.set(description.object_key, { data: bytes, type: 'image/webp' });
  assert.equal(await storage.confirmVersion(description), null);
  objects.set(description.object_key, { data: Buffer.concat([bytes, Buffer.from('!')]), type: description.content_type });
  assert.equal(await storage.confirmVersion(description), null);
  objects.set(description.object_key, { data: bytes, type: description.content_type });
  const signed = new URL(await storage.preview(description, until));
  const preview = await storage.readPreview(signed.searchParams.get('token'));
  assert.deepEqual(preview, { bytes, type: description.content_type });

  await storage.writeAvatar(rendition, bytes);
  await storage.writeAvatar(rendition, bytes);
  await assert.rejects(storage.writeAvatar(rendition, Buffer.alloc(bytes.length)), /rendition write failed/);
  assert.deepEqual(await storage.readAvatar(rendition), bytes);
  assert.equal(requests.filter(([method]) => method === 'POST').length, 3);
});

test('Supabase cleanup stops on provider errors, invalid entries and undeleted objects', async t => {
  const { storage, response, requests } = await setup(t);
  const directory = 'renditions/posts/post-1/';
  response.bucket = () => new Response('unavailable', { status: 503 });
  await assert.rejects(storage.ready(), /media bucket is unavailable/);
  response.list = () => new Response('unavailable', { status: 503 });
  await assert.rejects(storage.removeVersions(directory, false), /storage list failed/);

  response.list = () => Response.json([{ id: 'first', name: 'folder/nested.webp' }]);
  await assert.rejects(storage.removeVersions(directory, false), /Unexpected entry/);
  await assert.rejects(storage.removeVersions(directory, true), /Invalid media cleanup key/);
  assert.ok(requests.every(([method]) => method !== 'DELETE'));

  response.list = () => Response.json([{ id: 'first', name: 'first.webp' }]);
  response.remove = () => new Response('try again', { status: 503 });
  await assert.rejects(storage.removeVersions(directory, false), /storage removal failed/);
  response.remove = () => Response.json([]);
  await assert.rejects(storage.removeVersions(directory, false), /storage removal did not complete/);
  assert.equal(requests.filter(([method]) => method === 'DELETE').length, 2);
});

test('Core rejects malformed multipart headers and enforces the bounded upload stream', async t => {
  const { app, requests } = await setup(t);
  const malformed = await app.inject({
    method: 'POST', url: '/_media/upload', payload: Buffer.from('data'),
    headers: { 'content-type': 'multipart/form-data' },
  });
  assert.equal(malformed.statusCode, 400, malformed.body);
  assert.equal(malformed.json().code, 'INVALID_REQUEST');

  const boundary = 'test-upload-boundary';
  const oversized = await app.inject({
    method: 'POST', url: '/_media/upload',
    payload: Readable.from([Buffer.alloc(maxImageBytes + 8193)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + boundary },
  });
  assert.equal(oversized.statusCode, 413, oversized.body);
  assert.equal(oversized.json().code, 'IMAGE_TOO_LARGE');
  assert.deepEqual(requests, []);
});

test('Core rejects invalid, expired and partial multipart requests before creating an object', async t => {
  const { app, storage, objects, requests } = await setup(t);
  const deadline = new Date(Date.now() + 120_000);
  const grant = await storage.upload(description, deadline);
  assert.equal(+grant.expiration, +deadline);
  const token = grant.fields.grant;
  const tampered = (token.startsWith('a') ? 'b' : 'a') + token.slice(1);
  const requestsToReject = [
    [tampered, bytes, {}, 403],
    [token, bytes.subarray(1), {}, 422],
    [token, bytes, { type: 'image/webp' }, 422],
    [token, bytes, { final: '' }, 400],
    [token, bytes, { extra: '\r\nContent-Disposition: form-data; name="illegal"\r\n\r\n1\r\n--test-upload-boundary--' }, 400],
  ];
  for (const [formToken, body, options, expectedStatus] of requestsToReject) {
    const result = await multipart(app, formToken, body, options);
    assert.equal(result.statusCode, expectedStatus, result.body);
  }
  t.mock.method(Date, 'now', () => +grant.expiration);
  const expired = await multipart(app, token, bytes);
  assert.equal(expired.statusCode, 403, expired.body);
  assert.equal(objects.size, 0);
  assert.deepEqual(requests, []);
});

test('Core accepts exactly 10,000,000 bytes and rejects a larger streamed file', async t => {
  const { app, storage, objects } = await setup(t);
  const data = Buffer.alloc(maxImageBytes, 0x5a);
  const image = {
    ...description, object_key: 'uploads/posts/post-boundary',
    size_bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'),
  };
  const grant = await storage.upload(image, new Date(Date.now() + 120_000));
  const oversized = await multipart(app, grant.fields.grant, Buffer.concat([data, Buffer.from('!')]));
  assert.equal(oversized.statusCode, 413, oversized.body);
  assert.equal(objects.size, 0);
  const valid = await multipart(app, grant.fields.grant, data);
  assert.equal(valid.statusCode, 204, valid.body);
  assert.deepEqual(objects.get(image.object_key).data, data);
});

test('Core preserves avatar confirmation ownership and idempotency with Supabase', async t => {
  const sessionEnd = new Date(Date.now() + 120_000);
  const owner = 'a'.repeat(43);
  const other = 'b'.repeat(43);
  const inserted = { ...description, upload_id: avatarId, updated_at: new Date(),
    confirmation_expires_at: sessionEnd, status: 'pendingUpload', failure_code: null };
  let expectedVersion;
  const db = scriptedDb(
    { sql: /WHERE account_id = \$1 AND upload_id = \$2 FOR UPDATE/, check: args => assert.deepEqual(args, [other, avatarId]) },
    { sql: /WHERE account_id = \$1 AND upload_id = \$2 FOR UPDATE/, rows: [inserted],
      check: args => assert.deepEqual(args, [owner, avatarId]) },
    { sql: /SET source_version = \$2/, rows: [{ ...inserted, status: 'processing' }],
      check: args => assert.deepEqual(args.slice(0, 2), [avatarId, expectedVersion]) },
    { sql: /WHERE account_id = \$1 AND upload_id = \$2 FOR UPDATE/, rows: [{ ...inserted, status: 'processing' }] },
  );
  const identity = { async withSession(token, _write, run) {
    assert.ok([owner, other].includes(token));
    return { status: 'allowed', value: await run(db, { account_id: token }, { expires_at: sessionEnd }, new Date()) };
  } };
  const { app, storage, requests } = await setup(t, (app, storage) => app.register(scope =>
    registerAvatarUploads(scope, identity, storage)));
  const grant = await storage.upload(description, sessionEnd);
  const posted = await multipart(app, grant.fields.grant, bytes);
  assert.equal(posted.statusCode, 204, posted.body);
  expectedVersion = posted.headers['x-amz-version-id'];
  const confirm = (token, payload = {}) => app.inject({
    method: 'POST', url: '/api/v1/uploads/' + avatarId + '/confirmations',
    headers: { authorization: 'Bearer ' + token }, payload,
  });
  const denied = await confirm(other, { objectVersion: expectedVersion });
  assert.equal(denied.statusCode, 404, denied.body);
  assert.equal(requests.length, 1);
  const accepted = await confirm(owner);
  assert.equal(accepted.statusCode, 202, accepted.body);
  assert.equal(accepted.json().status, 'processing');
  const retried = await confirm(owner);
  assert.equal(retried.statusCode, 200, retried.body);
  assert.equal(requests.length, 2);
  db.assertDone();
});

test('Core serves authorized rendition previews, expires them, and cleans only the requested prefix', async t => {
  const { app, storage, response, objects } = await setup(t);
  await storage.ready();
  response.bucketPublic = true;
  await assert.rejects(storage.ready(), /must be private/);
  const rendition = 'renditions/posts/post-1/lease.webp';
  const neighbor = 'renditions/posts/post-10/lease.webp';
  await storage.writeAvatar(rendition, bytes);
  await storage.writeAvatar(neighbor, bytes);
  const expiry = new Date(Date.now() + 55_000);
  assert.equal(await storage.signPostPreview(description.object_key, description.content_type, expiry), null);
  const preview = new URL(await storage.signPostPreview(rendition, 'image/webp', expiry));
  assert.equal(preview.origin, origin);
  const viaCore = await app.inject({ url: preview.pathname + preview.search });
  assert.equal(viaCore.statusCode, 200, viaCore.body);
  assert.equal(viaCore.headers['cache-control'], 'private, no-store');
  assert.equal(viaCore.headers['content-type'], 'image/webp');
  assert.deepEqual(viaCore.rawPayload, bytes);
  assert.equal((await app.inject({ url: preview.pathname + '?token=forged' })).statusCode, 404);
  assert.equal((await app.inject({ url: preview.pathname + '?key=' + rendition })).statusCode, 404);
  t.mock.method(Date, 'now', () => +expiry);
  assert.equal((await app.inject({ url: preview.pathname + preview.search })).statusCode, 404);
  await storage.removeVersions('renditions/posts/post-1/', false);
  assert.deepEqual([...objects.keys()], [neighbor]);
  await storage.removeVersions(neighbor, true);
  assert.equal(objects.size, 0);
});

test('Core surfaces storage quota failure and leaves the grant usable for retry', async t => {
  const { app, storage, response, requests } = await setup(t);
  const grant = await storage.upload(description, new Date(Date.now() + 120_000));
  response.failWrite = () => Response.json({ code: 'EntityTooLarge', message: 'storage limit' }, { status: 400 });
  const blocked = await multipart(app, grant.fields.grant, bytes);
  assert.equal(blocked.statusCode, 503, blocked.body);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(blocked.body, /storage limit|sb_secret/);
  response.failWrite = undefined;
  const retried = await multipart(app, grant.fields.grant, bytes);
  assert.equal(retried.statusCode, 204, retried.body);
});
