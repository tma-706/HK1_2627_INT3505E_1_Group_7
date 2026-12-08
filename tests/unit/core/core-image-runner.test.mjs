import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startImageWorker } from '../../../apps/core/dist/modules/media/image-runner.js';
import { createDraftUploadCleanup } from '../../../apps/core/dist/modules/posts/draft-image-worker.js';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const sharp = requireCore('sharp');

test('the image-only runner drains one job on shutdown and processes the other after restart', { timeout: 5000 }, async t => {
  const input = await sharp({ create: { width: 12, height: 8, channels: 3, background: 'blue' } }).png().toBuffer();
  const post = { upload_id: 'post-fixture', content_type: 'image/png', source_version: 'one', attempts: 1, post_type: 'found' };
  const avatar = { upload_id: 'avatar-fixture', content_type: 'image/png', source_version: 'two', attempts: 0 };
  const { promise: rendering, resolve: postStarted } = Promise.withResolvers();
  const { promise: drain, resolve: releasePost } = Promise.withResolvers();
  const { promise: finished, resolve: avatarSaved } = Promise.withResolvers();
  const interrupted = new Promise((_, reject) => {
    t.signal.addEventListener('abort', () => reject(t.signal.reason), { once: true });
  });
  const writes = new Map();
  const db = {
    async query(sql, args) {
      if (sql.includes('WITH due')) {
        if (sql.includes('public.draft_photo_uploads')) return { rows: post.status ? [] : [post] };
        if (sql.includes('public.profile_uploads')) return { rows: avatar.status ? [] : [{ ...avatar, lease_id: args[0] }] };
      }
      if (sql.includes('attempts = attempts + 1')) return { rows: [] };
      const job = sql.includes('public.draft_photo_uploads') ? post : avatar;
      assert.match(sql, /UPDATE public\.(draft_photo_uploads|profile_uploads) SET status/);
      assert.equal(args[0], job.upload_id);
      job.status = args[2];
      job.rendition = args[4];
      return { rows: [] };
    },
    async connect() {
      return {
        async query(sql) {
          assert.match(sql, /^(BEGIN|COMMIT)$|SELECT upload_id.*FROM public\.(profile_uploads|draft_photo_uploads)/s);
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const storage = {
    async readSource(image) {
      if (image.object_key.startsWith('uploads/posts/')) {
        postStarted();
        await drain;
      }
      return input;
    },
    async writeAvatar(key, bytes) {
      writes.set(key, bytes);
    },
  };
  const errors = [];
  const logger = {
    info(message) {
      if (message === 'Image worker avatar: ready') avatarSaved();
    },
    error(message) { errors.push(message); },
  };

  const first = startImageWorker(db, storage, logger);
  try {
    await Promise.race([rendering, interrupted]);
    const stopped = first.stop();
    assert.equal(writes.size, 0);
    releasePost();
    await stopped;
    assert.equal(post.status, 'ready');
    assert.equal(avatar.status, undefined);
  } finally {
    releasePost();
    await first.stop();
  }

  const restarted = startImageWorker(db, storage, logger);
  try {
    await Promise.race([finished, interrupted]);
    assert.equal(avatar.status, 'ready');
    assert.equal(writes.size, 2);
    for (const job of [post, avatar]) {
      const metadata = await sharp(writes.get(job.rendition)).metadata();
      assert.equal(metadata.format, 'webp');
    }
  } finally {
    await restarted.stop();
  }
  assert.deepEqual(errors, []);
});

test('expired draft cleanup keeps the grant and retries a failed exact-object deletion', async () => {
  const queries = [];
  const db = {
    async connect() {
      return {
        async query(sql, args) {
          const statement = sql.trim();
          if (statement.startsWith('SELECT')) {
            assert.match(statement, /status IN \('pendingUpload', 'ready', 'rejected', 'failed', 'expired'\) AND cleaned_at IS NULL/);
            assert.match(statement, /confirmation_expires_at <= now\(\).*upload_expires_at <= now\(\).*updated_at <= now\(\).*SKIP LOCKED/s);
            assert.deepEqual(args, [24]);
            queries.push('select');
            return { rows: [{ upload_id: 'post-expired' }] };
          }
          if (statement.startsWith('UPDATE')) {
            assert.equal(statement, 'UPDATE public.draft_photo_uploads SET cleaned_at = now() WHERE upload_id = $1');
            assert.deepEqual(args, ['post-expired']);
            queries.push('cleaned');
          } else queries.push(statement);
          return { rows: [] };
        },
        release() { queries.push('release'); },
      };
    },
  };
  let fail = true;
  const storage = {
    async removeVersions(key, exact) {
      assert.equal(key, 'uploads/posts/post-expired');
      assert.equal(exact, true);
      queries.push('delete');
      if (fail) throw new Error('Temporary storage failure');
    },
  };
  const cleanup = createDraftUploadCleanup(db, storage, 24);
  await assert.rejects(cleanup(), /Temporary storage failure/);
  fail = false;
  assert.equal(await cleanup(), 'cleaned');
  assert.deepEqual(queries, [
    'BEGIN', 'select', 'delete', 'ROLLBACK', 'release',
    'BEGIN', 'select', 'delete', 'cleaned', 'COMMIT', 'release',
  ]);
});

test('image worker isolates a failing job and retries it after backoff', { timeout: 5000 }, async t => {
  const { promise: cleanupRan, resolve: finishSweep } = Promise.withResolvers();
  const { promise: retried, resolve: retryStarted } = Promise.withResolvers();
  const interrupted = new Promise((_, reject) => {
    t.signal.addEventListener('abort', () => reject(t.signal.reason), { once: true });
  });
  const errors = [];
  const queries = [];
  let postAttempts = 0;
  const db = {
    async query(sql) {
      if (sql.includes('public.draft_photo_uploads')) {
        if (++postAttempts === 1) throw new Error('Temporary database failure');
        retryStarted();
        return { rows: [] };
      }
      assert.match(sql, /public\.profile_uploads/);
      queries.push('avatar');
      return { rows: [] };
    },
    async connect() {
      let draftCleanup = false;
      return {
        async query(sql) {
          if (sql.includes('public.draft_photo_uploads')) {
            draftCleanup = true;
            queries.push('post photo cleanup');
          }
          if (sql.includes('public.profile_uploads')) queries.push('avatar cleanup');
          return { rows: [] };
        },
        release() { if (draftCleanup) finishSweep(); },
      };
    },
  };
  const worker = startImageWorker(db, {}, {
    info: message => assert.fail(message),
    error: message => errors.push(message),
  });
  try {
    await Promise.race([cleanupRan, interrupted]);
    assert.deepEqual(queries.slice(-2), ['avatar cleanup', 'post photo cleanup']);
    assert.equal(postAttempts, 1);
    await Promise.race([retried, interrupted]);
  } finally {
    await worker.stop();
  }
  assert.deepEqual(errors, ['Image worker could not process post photo']);
  assert.ok(queries.includes('avatar'));
  assert.equal(postAttempts, 2);
});
