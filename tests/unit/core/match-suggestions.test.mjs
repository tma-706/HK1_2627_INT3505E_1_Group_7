import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import sharp from '../../../apps/core/node_modules/sharp/dist/index.mjs';
import { registerMatchSuggestions } from '../../../apps/core/dist/modules/posts/match-suggestions.js';

const url = '/api/v1/me/posts/lost/match-suggestions';
const token = 't'.repeat(43);
const headers = { authorization: `Bearer ${token}` };
const defaultContext = { occurredAt: new Date(0), occurredUntil: null, latitude: null, longitude: null, radiusM: null };
const lost = { title: 'Ví đen owner@example.test', description: 'Ví da đen, liên hệ owner@example.test.' };
const candidates = [
  { postId: 'b', title: 'Ví khóa kéo finder@example.test', description: 'Ví da đen khóa kéo bạc' },
  { postId: 'a', title: 'Ví có ngăn thẻ', description: 'Ví da đen có ngăn thẻ' },
  { postId: 'c', title: 'Bình nước', description: 'Bình nước màu xanh' },
];
const score = (candidatePostId, value) => ({ candidatePostId, score: value });

async function fixture(t, options = {}) {
  const app = Fastify();
  t.after(() => app.close());
  let sessionCalls = 0;
  let inTransaction = false;
  let rankCalls = 0;
  const account = { account_id: 'owner' };
  const galleryCandidates = (options.candidates ?? candidates).map(post => ({ ...defaultContext, ...post }));
  const lostSnapshot = { ...defaultContext, ...lost, ...options.lostContext };
  const scores = options.scores ?? [score('b', 0.96), score('a', 0.96), score('c', 0.61)];
  const identity = {
    async withSession(input, write, operation) {
      assert.equal(write, false);
      if (input !== token) return { status: 'invalidSession' };
      if (options.forbidden) return { status: 'forbidden' };
      sessionCalls++;
      if (options.revoke && sessionCalls === 2) return { status: 'invalidSession' };
      inTransaction = true;
      try {
        const value = await operation({
          async query(sql, params) {
            if (sql.includes('UNION ALL')) {
              assert.deepEqual(params, ['lost', 'owner', sessionCalls === 1 ? ['b', 'a', 'c'] : ['b']]);
              return { rows: [{ postId: 'lost', key: options.editPhoto && sessionCalls === 2 ? 'new-lost.webp' : 'lost.webp' },
                { postId: 'b', key: 'found.webp' }] };
            }
            if (/author_account_id/.test(sql)) {
              assert.deepEqual(params, ['lost', 'owner']);
              assert.match(sql, /type = 'lost'[\s\S]+status = 'open' AND visibility = 'visible'/);
              return { rows: options.otherOwner ? []
                : [sessionCalls === 2 ? { ...lostSnapshot, ...options.lostEdits } : lostSnapshot] };
            }
            assert.match(sql, /type = 'found' AND status = 'open' AND visibility = 'visible'/);
            if (sql.includes('LIMIT')) return { rows: galleryCandidates };
            assert.deepEqual(params, [scores.map(item => item.candidatePostId)]);
            return { rows: galleryCandidates
              .filter(row => row.postId !== options.hiddenFoundId)
              .map(row => ({ ...row, title: options.editedFoundId === row.postId ? 'Tiêu đề đã sửa' : row.title,
                occurredAt: options.timeEditedFoundId === row.postId ? new Date(+row.occurredAt + 1) : row.occurredAt,
                areaId: 'campus' })) };
          },
        }, account);
        return { status: 'allowed', value };
      } finally {
        inTransaction = false;
      }
    },
  };
  const rank = options.disabled ? undefined : async (query, gallery) => {
    rankCalls++;
    assert.equal(inTransaction, false);
    const { imageBase64: queryImage, ...queryText } = query;
    assert.deepEqual(queryText, { title: 'Ví đen [đã che]', description: 'Ví da đen, liên hệ [đã che].' });
    assert.deepEqual(gallery.map(({ imageBase64, ...text }) => text), galleryCandidates.map(({ postId, title, description }) => ({
      postId, title: title.replace('finder@example.test', '[đã che]'), description,
    })));
    if (options.storage) {
      const readWebp = value => sharp(Buffer.from(value, 'base64')).metadata();
      assert.equal((await readWebp(queryImage)).format, 'webp');
      assert.equal((await readWebp(gallery[0].imageBase64)).width, 224);
      assert.deepEqual(gallery.slice(1), candidates.slice(1));
    } else assert.equal(queryImage, undefined);
    if (options.fail) throw new Error('Service offline');
    return scores;
  };
  await app.register(scope => registerMatchSuggestions(scope, identity, rank, options.storage));
  return { app, rankCalls: () => rankCalls };
}

test('ranks eligible Found posts including low scores and handles ties by ID', async t => {
  const { app, rankCalls } = await fixture(t);
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.json().items.map(item => item.candidatePostId), ['a', 'b', 'c']);
  assert.equal(response.json().items[0].occurredAt, '1970-01-01T00:00:00.000Z');
  assert.equal(rankCalls(), 1);
});

test('sends renditions for matching and ranks by the combined score', async t => {
  const image = await sharp({ create: { width: 300, height: 180, channels: 3, background: 'blue' } }).webp().toBuffer();
  const storage = { async readAvatar() { return image; } };
  const scores = [
    { ...score('b', 0.89), titleScore: 0.86, textScore: 0.96, imageScore: 0.88 },
    { ...score('a', 0.95), titleScore: 0.95, textScore: 0.95 },
    { ...score('c', 0.91), titleScore: 0.875, textScore: 0.98 },
  ];
  const { app } = await fixture(t, { storage, scores });
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().items.map(item => item.candidatePostId), ['a', 'c', 'b']);
  assert.ok(response.json().items.every(item => !('titleScore' in item || 'imageScore' in item || 'textScore' in item)));

  const edited = await fixture(t, { storage, scores, editPhoto: true });
  assert.equal((await edited.app.inject({ url, headers })).statusCode, 409);
});

test('combines the model score with distance bands and the Lost time window', async t => {
  const start = new Date('2026-12-12T02:00:00Z');
  const end = new Date('2026-12-12T04:00:00Z');
  const lostContext = { latitude: 21, longitude: 105, radiusM: 100, occurredAt: start, occurredUntil: end };
  const posts = [
    { postId: 'far', latitude: 21.004, longitude: 105, occurredAt: start },
    { postId: 'near-later', latitude: 21.0001, longitude: 105, occurredAt: new Date('2026-12-13T04:00:00Z') },
    { postId: 'no-location', occurredAt: end },
    { postId: 'near-in-window', latitude: 21.0001, longitude: 105, occurredAt: new Date('2026-12-12T03:00:00Z') },
  ].map(post => ({ ...post, title: 'Ví đen', description: 'Tìm thấy ví da' }));
  const scores = [score('far', 0.65), score('near-later', 0.55), score('no-location', 0.5), score('near-in-window', 0.5)];
  const { app } = await fixture(t, { candidates: posts, scores, lostContext });
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  const items = response.json().items;
  assert.deepEqual(items.map(item => item.candidatePostId), ['near-in-window', 'no-location', 'near-later', 'far']);
  assert.deepEqual(items.map(item => Number(item.score.toFixed(4))), [0.65, 0.5882, 0.535, 0.455]);
  assert.ok(items.every(item => !('latitude' in item || 'longitude' in item || 'radiusM' in item)));
});

test('returns the ten highest scores after dropping posts that are no longer visible', async t => {
  const gallery = Array.from({ length: 12 }, (_, index) => ({ postId: `post-${index}`, title: `Found ${index}`, description: `Description ${index}` }));
  const scores = gallery.map((post, index) => score(post.postId, (index - 10) / 20));
  const { app } = await fixture(t, { candidates: gallery, scores, hiddenFoundId: 'post-11' });
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().items.map(item => item.candidatePostId),
    gallery.slice(1, 11).reverse().map(post => post.postId));
});

test('requires a valid session and a Lost post readable by its owner', async t => {
  for (const [options, sendHeaders, status] of [
    [{}, undefined, 401], [{ forbidden: true }, headers, 403], [{ otherOwner: true }, headers, 404],
  ]) {
    const { app, rankCalls } = await fixture(t, options);
    assert.equal((await app.inject({ url, headers: sendHeaders })).statusCode, status);
    assert.equal(rankCalls(), 0);
  }
});

test('rechecks session, text, spatial and temporal inputs, and Found visibility after scoring', async t => {
  for (const [options, status] of [
    [{ revoke: true }, 401], [{ lostEdits: { description: 'Mô tả đã sửa' } }, 409],
    [{ lostEdits: { title: 'Tiêu đề đã sửa' } }, 409], [{ hiddenFoundId: 'a' }, 200], [{ editedFoundId: 'a' }, 200],
    [{ lostEdits: { occurredUntil: new Date(60_000) } }, 409], [{ lostEdits: { radiusM: 100 } }, 409],
    [{ timeEditedFoundId: 'a' }, 200],
  ]) {
    const { app } = await fixture(t, options);
    const response = await app.inject({ url, headers });
    assert.equal(response.statusCode, status);
    if (status === 200) assert.deepEqual(response.json().items.map(item => item.candidatePostId), ['b', 'c']);
  }
});

test('handles empty galleries, oversized galleries and unavailable or invalid model output', async t => {
  for (const [options, status, calls] of [
    [{ candidates: [] }, 200, 0], [{ candidates: Array(201).fill(candidates[0]) }, 503, 0],
    [{ disabled: true }, 503, 0], [{ fail: true }, 503, 1],
    [{ scores: [score('other', 0.99), score('a', 0.93), score('c', 0.6)] }, 503, 1],
  ]) {
    const { app, rankCalls } = await fixture(t, options);
    const response = await app.inject({ url, headers });
    assert.equal(response.statusCode, status);
    assert.equal(rankCalls(), calls);
    if (status === 200) assert.deepEqual(response.json(), { items: [] });
  }
});
