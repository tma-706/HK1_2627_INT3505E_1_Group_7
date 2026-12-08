import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerMedia } from '../../../apps/core/dist/modules/media/routes.js';
import { createMediaStorage, mediaStorageEnabled } from '../../../apps/core/dist/modules/media/storage.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const { S3Client, HeadObjectCommand, GetObjectCommand } = requireCore('@aws-sdk/client-s3');
const bytes = Buffer.from('synthetic-image');
const digest = value => createHash('sha256').update(value).digest('hex');
const image = { object_key: 'uploads/profile/image-1', content_type: 'image/png',
  size_bytes: bytes.length, sha256: digest(bytes) };
const availableUntil = new Date('2099-01-01T00:00:00Z');
const version = 'fixture-version';

function storageFor(t) {
  const config = {
    LF_MEDIA_PROVIDER: 's3',
    LF_S3_BUCKET: 'fixture-media', LF_S3_ENDPOINT: 'http://127.0.0.1:9999',
    LF_S3_PUBLIC_ENDPOINT: 'https://media.example.test', LF_S3_ACCESS_KEY: 'fixture-access-key',
    LF_S3_SECRET_KEY: 'fixture-secret-key', LF_S3_REGION: 'us-east-1', LF_MEDIA_UPLOAD_SECONDS: '120',
  };
  const prior = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  let storage;
  try {
    storage = createMediaStorage();
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  t.after(() => storage.close());
  return storage;
}

test('upload enforces expiration and signs a grant scoped to size, type, key and checksum', async t => {
  const storage = storageFor(t);
  t.mock.method(S3Client.prototype, 'send', () => assert.fail('Signing must not make a network call'));
  assert.equal(await storage.upload(image, new Date(0)), null);
  const grant = await storage.upload(image, availableUntil);
  assert.equal(new URL(grant.url).origin, 'https://media.example.test');
  assert.equal(grant.fields.key, image.object_key);
  assert.equal(grant.fields['x-amz-meta-sha256'], image.sha256);
  const policy = JSON.parse(Buffer.from(grant.fields.Policy, 'base64').toString());
  assert.ok(policy.conditions.some(condition => Array.isArray(condition) &&
    condition[0] === 'content-length-range' && condition[1] === bytes.length && condition[2] === bytes.length));
  assert.ok(policy.conditions.some(condition => condition['Content-Type'] === image.content_type));
});

test('confirmVersion accepts only the selected immutable version and matching metadata', async t => {
  const storage = storageFor(t);
  let metadata = { VersionId: version, ContentLength: bytes.length, ContentType: image.content_type,
    Metadata: { sha256: image.sha256 } };
  t.mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof HeadObjectCommand);
    assert.equal(command.input.VersionId, version);
    return metadata;
  });
  assert.equal(await storage.confirmVersion(image, version), version);
  for (const override of [{ VersionId: 'other' }, { VersionId: 'null' },
    { ContentLength: bytes.length + 1 }, { Metadata: { sha256: 'different' } }]) {
    const previous = metadata;
    metadata = { ...metadata, ...override };
    assert.equal(await storage.confirmVersion(image, version), null);
    metadata = previous;
  }
});

test('readSource pins the version and checks the bytes rather than trusting object metadata', async t => {
  const storage = storageFor(t);
  let input = bytes;
  t.mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof GetObjectCommand);
    assert.deepEqual([command.input.Key, command.input.VersionId], [image.object_key, version]);
    return { Body: Readable.from([input]) };
  });
  assert.deepEqual(await storage.readSource(image, version), bytes);
  input = Buffer.alloc(bytes.length, 1);
  assert.equal(await storage.readSource(image, version), null);
  input = Buffer.alloc(bytes.length + 1, 1);
  assert.equal(await storage.readSource(image, version), null);
});

test('signPostPreview returns an expiring private URL pinned to the rendition version', async t => {
  const storage = storageFor(t);
  t.mock.method(S3Client.prototype, 'send', () => assert.fail('Signing must not make a network call'));
  assert.equal(storage.signPostPreview(image.object_key, 'image/webp', new Date(0), version), null);
  const url = new URL(await storage.signPostPreview(image.object_key, 'image/webp', availableUntil, version));
  assert.equal(url.origin, 'https://media.example.test');
  assert.equal(url.searchParams.get('versionId'), version);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '60');
  assert.equal(url.searchParams.get('response-cache-control'), 'private, no-store');
});

test('legacy preview reads and signs the same verified version and rejects a checksum mismatch', async t => {
  const storage = storageFor(t);
  let input = bytes;
  t.mock.method(S3Client.prototype, 'send', async command => {
    if (command instanceof HeadObjectCommand) {
      assert.equal(command.input.Key, image.object_key);
      return { VersionId: version, ContentLength: bytes.length, ContentType: image.content_type,
        Metadata: { sha256: image.sha256 } };
    }
    assert.ok(command instanceof GetObjectCommand);
    assert.equal(command.input.VersionId, version);
    return { Body: Readable.from([input]) };
  });
  const url = new URL(await storage.preview(image, availableUntil));
  assert.equal(url.searchParams.get('versionId'), version);
  assert.equal(url.searchParams.get('response-cache-control'), 'private, no-store');
  input = Buffer.alloc(bytes.length, 1);
  assert.equal(await storage.preview(image, availableUntil), null);
});

test('legacy media route rejects an unverified member or an invalid avatar request before signing', async t => {
  const token = 'synthetic-fixture-token';
  const session = { member_id: 'member', email_verified: true, locked: false, expires_at: availableUntil };
  const lookup = { sql: /FROM public.media_sessions .*session.revoked_at IS NULL/,
    check: ([hash]) => assert.equal(hash, digest(token)) };
  const db = scriptedDb({ ...lookup, rows: [{ ...session, email_verified: false }] }, { ...lookup, rows: [session] });
  const app = Fastify();
  t.after(() => app.close());
  await registerMedia(app, db, { upload: () => assert.fail('Rejected requests must not sign media') });
  const request = { method: 'POST', url: '/api/v1/me/uploads', headers: {
    authorization: 'Bearer ' + token, 'idempotency-key': 'fixture',
  }, payload: { purpose: 'avatar', contentType: 'text/plain', sizeBytes: 10, sha256: image.sha256 } };
  assert.equal((await app.inject(request)).statusCode, 403);
  assert.equal((await app.inject(request)).statusCode, 400);
  db.assertDone();
});

test('media provisioning enables versioning and installs the upload lifecycle rule', async t => {
  const config = {
    LF_S3_BUCKET: 'fixture-media', LF_S3_ENDPOINT: 'http://127.0.0.1:9999',
    LF_S3_ADMIN_ACCESS_KEY: 'fixture-access-key', LF_S3_ADMIN_SECRET_KEY: 'fixture-secret-key',
  };
  const env = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, config);
  const executed = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(S3Client.prototype, 'send', async command => {
    executed.push(command);
    return {};
  });
  await import('../../../apps/core/dist/modules/media/provision.js');
  assert.deepEqual(executed.map(command => command.constructor.name), [
    'GetBucketVersioningCommand', 'PutBucketVersioningCommand', 'PutBucketLifecycleConfigurationCommand',
  ]);
  assert.equal(executed[1].input.VersioningConfiguration.Status, 'Enabled');
  assert.equal(executed[2].input.LifecycleConfiguration.Rules[0].Filter.Prefix, 'uploads/');
});

test('legacy media issues a valid grant and reads upload status within the active owner scope', async t => {
  const token = 'synthetic-fixture-token';
  const session = { member_id: 'member', email_verified: true, locked: false, expires_at: availableUntil };
  const lookup = { sql: /FROM public.media_sessions/, rows: [session] };
  const row = { upload_id: '30000000-3000-4000-8000-300000000000', purpose: 'avatar', content_type: 'image/png',
    size_bytes: bytes.length, sha256: image.sha256, form_fields: { fixture: 'value' },
    upload_expires_at: availableUntil, confirmation_expires_at: availableUntil, created_at: new Date('2026-12-04') };
  const db = scriptedDb(lookup, { sql: /INSERT INTO public.media_uploads/, rows: [row] }, lookup,
    { sql: /SELECT \* FROM public.media_uploads WHERE upload_id = \$1 AND owner_id = \$2/,
      check: args => assert.deepEqual(args, [row.upload_id, session.member_id]), rows: [row] });
  const app = Fastify();
  t.after(() => app.close());
  await registerMedia(app, db, {
    upload: async (file, expires) => {
      assert.equal(file.sha256, image.sha256);
      assert.equal(expires, availableUntil);
      return { url: 'https://media.example.test', fields: row.form_fields, expiration: availableUntil };
    },
    preview: async (_, expires) => {
      assert.ok(expires <= session.expires_at);
      return 'https://media.example.test/preview';
    },
  });
  const headers = { authorization: 'Bearer ' + token, 'idempotency-key': 'fixture' };
  const grant = await app.inject({ method: 'POST', url: '/api/v1/me/uploads', headers,
    payload: { purpose: 'avatar', contentType: 'image/png', sizeBytes: bytes.length, sha256: image.sha256 } });
  assert.equal(grant.statusCode, 201, grant.body);
  assert.equal(grant.headers.location, '/api/v1/uploads/' + row.upload_id);
  const status = await app.inject({ url: grant.headers.location, headers });
  assert.equal(status.statusCode, 200, status.body);
  assert.equal(status.json().previewUrl, 'https://media.example.test/preview');
  db.assertDone();
});

test('media storage rejects unsafe configuration and exposes private rendition I/O', async t => {
  const set = names => {
    const before = Object.fromEntries(Object.keys(names).map(key => [key, process.env[key]]));
    Object.assign(process.env, names);
    return () => {
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    };
  };
  for (const [config, message] of [
    [{ LF_MEDIA_PROVIDER: 's3', LF_S3_PUBLIC_ENDPOINT: 'http://media.example.test' }, /HTTPS origin/],
    [{ LF_MEDIA_PROVIDER: 's3', LF_S3_PUBLIC_ENDPOINT: 'https://media.example.test', LF_MEDIA_UPLOAD_SECONDS: '301' }, /integer between/],
  ]) {
    const restore = set({ LF_S3_BUCKET: 'fixture', LF_S3_ENDPOINT: 'http://127.0.0.1:9999', ...config });
    try { assert.throws(() => createMediaStorage(), message); } finally { restore(); }
  }
  const storage = storageFor(t);
  const calls = [];
  t.mock.method(S3Client.prototype, 'send', async command => {
    calls.push([command.constructor.name, command.input]);
    if (command.constructor.name === 'GetObjectCommand') return { Body: Readable.from([bytes]) };
    return {};
  });
  await storage.ready();
  await storage.writeAvatar('renditions/avatar.webp', bytes);
  assert.deepEqual(await storage.readAvatar('renditions/avatar.webp'), bytes);
  assert.equal(calls[0][0], 'ListObjectsV2Command');
  assert.equal(calls[1][1].CacheControl, 'no-store');
  assert.equal(calls[2][1].Key, 'renditions/avatar.webp');
});

test('media storage selects the configured provider before requesting private objects', t => {
  const config = {
    LF_MEDIA_PROVIDER: 'supabase',
    LF_MEDIA_UPLOAD_SECONDS: '120',
    LF_SUPABASE_URL: 'https://storage.example.test',
    LF_SUPABASE_STORAGE_BUCKET: 'fixture-media',
    LF_SUPABASE_STORAGE_KEY: 'sb_secret_fixture',
    LF_MEDIA_GRANT_SECRET: 'g'.repeat(32),
    LF_PUBLIC_GATEWAY_ORIGIN: 'https://core.example.test',
  };
  const prior = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, config);
  assert.equal(mediaStorageEnabled(), true);
  const storage = createMediaStorage();
  t.after(() => storage.close());
  assert.equal(storage.kind, 'supabase');
  assert.equal(storage.uploadEndpoint, 'https://core.example.test/_media/upload');
  delete process.env.LF_SUPABASE_STORAGE_KEY;
  assert.throws(() => createMediaStorage(), /LF_SUPABASE_STORAGE_KEY is required/);
  process.env.LF_MEDIA_PROVIDER = 'unknown';
  assert.throws(mediaStorageEnabled, /Invalid LF_MEDIA_PROVIDER/);
});

test('media storage removes only requested versions and follows version pagination', async t => {
  const storage = storageFor(t);
  const deleted = [];
  const batches = [
    { Versions: [{ Key: 'uploads/item', VersionId: 'v1' }, { Key: 'uploads/item-2', VersionId: 'v2' }],
      DeleteMarkers: [{ Key: 'uploads/item', VersionId: 'marker' }],
      IsTruncated: true, NextKeyMarker: 'marker-key', NextVersionIdMarker: 'marker-version' },
    { Versions: [{ Key: 'uploads/item', VersionId: 'v3' }] },
  ];
  t.mock.method(S3Client.prototype, 'send', async command => {
    const { input } = command;
    if (command.constructor.name === 'ListObjectVersionsCommand') {
      assert.equal(input.Prefix, 'uploads/item');
      if (batches.length === 1) assert.deepEqual([input.KeyMarker, input.VersionIdMarker], ['marker-key', 'marker-version']);
      return batches.shift();
    }
    assert.equal(command.constructor.name, 'DeleteObjectCommand');
    deleted.push([input.Key, input.VersionId]);
    return {};
  });
  await storage.removeVersions('uploads/item', true);
  assert.deepEqual(deleted, [['uploads/item', 'v1'], ['uploads/item', 'marker'], ['uploads/item', 'v3']]);
  assert.equal(batches.length, 0);
});

test('media storage handles absent objects and surfaces unexpected provider errors', async t => {
  const storage = storageFor(t);
  const { S3ServiceException } = requireCore('@aws-sdk/client-s3');
  const absent = new S3ServiceException({ name: 'NotFound', $fault: 'client', $metadata: { httpStatusCode: 404 } });
  const outage = new Error('Synthetic store outage');
  let fault = absent;
  t.mock.method(S3Client.prototype, 'send', async () => { throw fault; });
  assert.equal(await storage.confirmVersion(image, version), null);
  assert.equal(await storage.preview(image, availableUntil), null);
  fault = outage;
  await assert.rejects(storage.confirmVersion(image, version), error => error === outage);
  await assert.rejects(storage.preview(image, availableUntil), error => error === outage);
});

test('legacy media rechecks idempotent grant parameters and maps parser and dependency failures', async t => {
  const token = 'synthetic-fixture-token';
  const session = { member_id: 'member', email_verified: true, locked: false, expires_at: availableUntil };
  const lookup = { sql: /FROM public.media_sessions/, rows: [session] };
  const db = scriptedDb(lookup, lookup, { sql: /INSERT INTO public.media_uploads/ },
    { sql: /WHERE owner_id = \$1 AND idempotency_key = \$2/,
      check: args => assert.deepEqual(args, ['member', 'fixture']),
      rows: [{ purpose: 'avatar', content_type: 'image/png', size_bytes: 1, sha256: image.sha256 }] },
    { ...lookup, error: new Error('Synthetic database failure') });
  const app = Fastify();
  t.after(() => app.close());
  await registerMedia(app, db, { async upload() {
    return { url: 'https://media.example.test', fields: {}, expiration: availableUntil };
  } });
  const url = '/api/v1/me/uploads';
  const authorization = 'Bearer ' + token;
  const payload = { purpose: 'avatar', contentType: 'image/png', sizeBytes: bytes.length, sha256: image.sha256 };
  const send = headers => app.inject({ method: 'POST', url, headers, payload });
  assert.equal((await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: '{' })).statusCode, 400);
  assert.equal((await send({ authorization })).statusCode, 400);
  const headers = { authorization, 'idempotency-key': 'fixture' };
  assert.equal((await send(headers)).statusCode, 409);
  assert.equal((await send(headers)).statusCode, 503);
  db.assertDone();
});
