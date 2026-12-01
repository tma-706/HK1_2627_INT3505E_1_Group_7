import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { encryptToken } from '../apps/core/dist/modules/identity/credentials.js';
import { createEmailWorker } from '../apps/core/dist/modules/identity/email-jobs.js';
import { createDraftImageWorker } from '../apps/core/dist/modules/posts/draft-image-worker.js';
import { createAvatarWorker, createPasswordChangeMailer } from '../apps/core/dist/modules/profile/worker.js';

const sharp = createRequire(new URL('../apps/core/package.json', import.meta.url))('sharp');
const key = Buffer.alloc(32, 1);
const token = 'a'.repeat(43);
const start = Date.parse('2026-12-01T12:00:00Z');

function emailFixture({ attempts = 1, expiresIn = 60_000, invalidated = false } = {}) {
  const eventId = randomUUID();
  let time = start;
  let activeLease;
  const changes = [];
  const db = { async query(statement, args) {
    if (statement.startsWith('WITH due')) return { rows: [] };
    if (statement.startsWith('WITH candidate')) {
      activeLease = args[2];
      assert.equal(args[3].getTime(), start + 30_000);
      return { rows: [{ event_id: eventId, encrypted_token: encryptToken(token, key, eventId),
        lease_id: activeLease, attempts }] };
    }
    if (statement.startsWith('SELECT')) {
      assert.match(statement, /job\.lease_until > \$3/);
      return { rows: [{ email_normalized: 'worker@example.test', expires_at: new Date(start + expiresIn), invalidated }] };
    }
    const guard = args.at(-1);
    assert.ok(guard instanceof Date);
    assert.match(statement, /lease_until > \$[45]/);
    if (args[1] !== activeLease || guard.getTime() >= start + 30_000) return { rowCount: 0 };
    changes.push(args.slice(2, -1));
    return { rowCount: 1 };
  } };
  return {
    db, eventId, changes, clock: () => new Date(time),
    advance(milliseconds) { time += milliseconds; },
    replaceLease() { activeLease = randomUUID(); },
  };
}

test('identity email records retry backoff, expiry, exhaustion and revoked reset links', async () => {
  const fail = async () => { throw new Error('Temporary mailbox failure'); };
  for (const [options, purpose, expected, changes] of [
    [{ attempts: 2 }, 'verification', 'retry', [[new Date(start + 10_000)]]],
    [{ expiresIn: 5_000 }, 'verification', 'dead', [['DEAD', 'expired']]],
    [{ attempts: 4 }, 'verification', 'dead', [['DEAD', 'delivery_failed']]],
    [{ invalidated: true }, 'passwordReset', 'closed', [['DEAD', 'invalidated']]],
  ]) {
    const fixture = emailFixture(options);
    assert.equal(await createEmailWorker(fixture.db, key, fail, fixture.clock, purpose).processNext(), expected);
    assert.deepEqual(fixture.changes, changes);
  }
});

test('identity email reports delivery only when its database update wins the lease', async () => {
  const fixture = emailFixture();
  const send = async mail => assert.deepEqual(mail, { email: 'worker@example.test', token, eventId: fixture.eventId });
  assert.equal(await createEmailWorker(fixture.db, key, send, fixture.clock).processNext(), 'sent');
  assert.deepEqual(fixture.changes, [['SENT', null]]);

  for (const sendFails of [true, false]) {
    const late = emailFixture();
    const sendLate = async () => {
      if (sendFails) {
        late.replaceLease();
        throw new Error('Delivery failed after another Worker took the lease');
      }
      late.advance(30_000);
    };
    assert.equal(await createEmailWorker(late.db, key, sendLate, late.clock).processNext(), 'lease_lost');
    assert.deepEqual(late.changes, []);
  }
});

test('password change mail uses the active lease when reading the recipient and recording delivery', async t => {
  const eventId = randomUUID();
  const leaseId = randomUUID();
  const send = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(JSON.parse(options.body).Headers['Message-ID'], `<${eventId}@campus-lost-found.test>`);
    return new Response(null, { status: 200 });
  });
  const db = (hasRecipient, updated) => ({ async query(statement, args) {
    if (statement.startsWith('WITH stale')) return { rows: [] };
    if (statement.trimStart().startsWith('WITH due')) return { rows: [{ event_id: eventId, lease_id: leaseId, attempts: 1 }] };
    assert.match(statement, /lease_until > clock_timestamp\(\)/);
    assert.deepEqual(args.slice(0, 2), [eventId, leaseId]);
    if (statement.startsWith('SELECT')) return { rows: hasRecipient ? [{ email_normalized: 'worker@example.test' }] : [] };
    assert.deepEqual(args.slice(2), ['SENT', 5]);
    return { rowCount: updated };
  } });
  const mailbox = new URL('http://mailbox.example.test');
  assert.equal(await createPasswordChangeMailer(db(false, 0), mailbox)(), 'lease_lost');
  assert.equal(send.mock.callCount(), 0);
  assert.equal(await createPasswordChangeMailer(db(true, 0), mailbox)(), 'lease_lost');
  assert.equal(await createPasswordChangeMailer(db(true, 1), mailbox)(), 'SENT');
  assert.equal(send.mock.callCount(), 2);
});

test('late avatar and post image jobs remove only the rendition written under their own lease', async () => {
  const image = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer();
  for (const [createWorker, folder] of [[createAvatarWorker, 'avatar'], [createDraftImageWorker, 'posts']]) {
    const uploadId = randomUUID();
    const operations = [];
    let lease;
    const db = { async query(statement, args) {
      if (statement.trimStart().startsWith('WITH due')) {
        [lease] = args;
        return { rows: [{ upload_id: uploadId, content_type: 'image/png', size_bytes: image.length,
          sha256: 'synthetic', source_version: 'fixture', post_type: 'lost', attempts: 1, lease_id: lease }] };
      }
      assert.match(statement, /lease_until > clock_timestamp\(\)/);
      assert.deepEqual(args.slice(0, 3), [uploadId, lease, 'ready']);
      return { rowCount: 0 };
    } };
    const storage = {
      readSource: async () => image,
      async writeAvatar(path, data) {
        assert.equal((await sharp(data).metadata()).format, 'webp');
        operations.push(['write', path]);
      },
      async removeVersions(path, exact) { operations.push(['remove', path, exact]); },
    };
    assert.equal(await createWorker(db, storage)(), 'lease_lost');
    const path = `renditions/${folder}/${uploadId}/${lease}.webp`;
    assert.deepEqual(operations, [['write', path], ['remove', path, true]]);
  }
});

test('avatar and post image jobs report terminal failure at the retry limit', async () => {
  for (const [createWorker, attempts, failureIndex] of [[createAvatarWorker, 3, 3], [createDraftImageWorker, 4, 4]]) {
    const db = { async query(statement, args) {
      if (statement.includes('WITH due')) return { rows: [{ upload_id: randomUUID(), lease_id: args[0], attempts }] };
      assert.equal(args[2], 'failed');
      assert.equal(args[failureIndex], 'PROCESSING_UNAVAILABLE');
      assert.match(statement, /lease_until > clock_timestamp\(\)/);
      return { rowCount: 1 };
    } };
    const storage = { readSource: async () => { throw new Error('Temporary storage failure'); } };
    assert.equal(await createWorker(db, storage)(), 'failed');
  }
});
