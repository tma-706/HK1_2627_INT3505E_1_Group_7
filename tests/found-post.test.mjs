import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { draftFields, maskText, publishableText, questionWarnings } from '../apps/core/dist/modules/posts/draft-policy.js';
import { createDraftImageWorker } from '../apps/core/dist/modules/posts/draft-image-worker.js';
import { registerPostDrafts } from '../apps/core/dist/modules/posts/drafts.js';

const requireCore = createRequire(new URL('../apps/core/package.json', import.meta.url));
const sharp = requireCore('sharp');
const Fastify = requireCore('fastify');
const found = { type: 'found', title: 'Bình nước', description: 'Một bình nước được tìm thấy tại thư viện.',
  occurredAt: '2026-12-01T09:00:00Z', custody: 'heldByFinder' };

test('Found draft accepts omitted category and optional location', () => {
  const draft = draftFields(found);
  assert.equal(draft.category_id, 'uncategorized');
  assert.equal(draft.location, null);
  assert.throws(() => draftFields({ ...found, title: 'Ví' }), { status: 400 });
  assert.throws(() => draftFields({ ...found, occurredAt: '2026-02-30T09:00:00Z' }), { status: 400 });
  assert.throws(() => draftFields({ ...found, location: { kind: 'point', point: { latitude: 0, longitude: 0 } } }), { status: 422 });
});

test('warning review uses public text and processed image clues', () => {
  const title = maskText('Bình nước xanh, liên hệ test@example.test');
  assert.equal(title, 'Bình nước xanh, liên hệ [đã che]');
  assert.equal(publishableText('Bình nước', 'Một bình nước được tìm thấy tại thư viện. test@example.test'), false);
  const questions = [{ questionId: '1', text: 'Bình nước có màu gì?' }];
  const clues = { title, description: found.description, occurredAt: found.occurredAt,
    areaId: 'vnu-xuan-thuy', custody: 'heldByFinder', photos: ['xanh'] };
  assert.deepEqual(questionWarnings(questions, clues), [
    { questionId: '1', code: 'VERIFICATION_QUESTION_TOO_EASY', publicFields: ['title', 'photos'] },
  ]);
  assert.deepEqual(questionWarnings([{ questionId: '2', text: 'Màu của vật ở bên trong bình là gì?' }], clues), []);
});

test('draft HTTP rules refuse missing and unauthorized sessions with private headers', async () => {
  const app = Fastify();
  // This double exercises HTTP mapping. Real token validation is covered at the Gateway.
  const identity = { withSession: async token => ({ status: token ? 'forbidden' : 'invalidSession' }) };
  try {
    await app.register(scope => registerPostDrafts(scope, identity, 'https://localhost'));
    for (const [headers, status] of [[{}, 401], [{ authorization: 'Bearer ' + 'a'.repeat(43) }, 403]]) {
      const response = await app.inject({ method: 'POST', url: '/api/v1/post-drafts', payload: found, headers });
      assert.equal(response.statusCode, status);
      assert.equal(response.headers['cache-control'], 'no-store');
      if (status === 401) assert.equal(response.headers['www-authenticate'], 'Bearer');
    }
  } finally { await app.close(); }
});

test('worker requires a full mask when the detector is unavailable and stores clues only for the final rendition', async () => {
  const source = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ff0000' } })
    .jpeg().withExif({ IFD0: { Artist: 'Synthetic fixture' } }).toBuffer();
  assert.ok((await sharp(source).metadata()).exif);
  const input = { upload_id: 'post-fixture', content_type: 'image/jpeg', size_bytes: source.length,
    sha256: 'fixture', source_version: 'fixture-version', regions: null, attempts: 1, post_type: 'found' };
  let saved, completion;
  const storage = {
    readSource: async () => source,
    writeAvatar: async (_key, data) => { saved = data; },
  };
  const db = job => ({ query: async (statement, params) => {
    if (statement.includes('WITH due')) return { rows: [job] };
    completion = params;
    return { rowCount: 1 };
  } });
  assert.equal(await createDraftImageWorker(db(input), storage)(), 'awaitingRedaction');
  assert.equal(saved, undefined);
  const mask = { x: 0, y: 0, width: 1, height: 1 };
  assert.equal(await createDraftImageWorker(db({ ...input, regions: [mask] }), storage)(), 'ready');
  assert.deepEqual(completion[6], []);
  assert.equal((await sharp(saved).metadata()).exif, undefined);
  assert.equal((await sharp(saved).metadata()).format, 'webp');
  assert.equal(await createDraftImageWorker(db(input), storage, async () => [])(), 'ready');
  assert.deepEqual(completion[6], ['đỏ']);
});

test('Lost drafts default category and keep legacy category values when patched', () => {
  const body = { type: 'lost', title: 'Bình nước', description: 'Tôi để quên một bình nước ở thư viện.',
    occurredAt: found.occurredAt, location: { kind: 'circle', center: { latitude: 21.037, longitude: 105.782 }, radiusM: 60 } };
  assert.equal(draftFields(body).category_id, 'uncategorized');
  const legacy = draftFields({ ...body, categoryId: 'bottles' });
  const updated = draftFields({ location: null }, legacy);
  assert.equal(updated.category_id, 'bottles');
  assert.equal(updated.area_id, null);
});

test('Lost image processing produces a private WebP without the Found detector', async () => {
  const source = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ff0000' } })
    .jpeg().withExif({ IFD0: { Artist: 'Synthetic Lost fixture' } }).toBuffer();
  const job = { upload_id: 'post-lost-fixture', content_type: 'image/jpeg', size_bytes: source.length,
    sha256: 'fixture', source_version: 'fixture-version', regions: null, attempts: 1, post_type: 'lost' };
  let saved, completion, detectorCalled = false;
  const storage = { readSource: async () => source, writeAvatar: async (_key, bytes) => { saved = bytes; } };
  const db = { query: async (statement, params) => {
    if (statement.includes('WITH due')) return { rows: [job] };
    completion = params;
    return { rowCount: 1 };
  } };
  assert.equal(await createDraftImageWorker(db, storage, async () => { detectorCalled = true; return null; })(), 'ready');
  assert.equal(detectorCalled, false);
  assert.equal(completion[2], 'ready');
  assert.equal(completion[3], null);
  assert.deepEqual(completion[6], []);
  const metadata = await sharp(saved).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.xmp, undefined);
});
