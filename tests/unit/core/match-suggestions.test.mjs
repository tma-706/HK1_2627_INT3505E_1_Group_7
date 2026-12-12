import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import { registerMatchSuggestions } from '../../../apps/core/dist/modules/posts/match-suggestions.js';

const url = '/api/v1/me/posts/lost/match-suggestions';
const token = 't'.repeat(43);
const headers = { authorization: `Bearer ${token}` };
const lost = { description: 'Ví da đen, liên hệ owner@example.test.' };
const candidates = [
  { postId: 'b', description: 'Ví da đen khóa kéo bạc' },
  { postId: 'a', description: 'Ví da đen có ngăn thẻ' },
  { postId: 'c', description: 'Bình nước màu xanh' },
];
const score = (candidatePostId, value) => ({ candidatePostId, score: value });

async function fixture(t, options = {}) {
  const app = Fastify();
  t.after(() => app.close());
  let sessionCalls = 0;
  let inTransaction = false;
  let rankCalls = 0;
  const account = { account_id: 'owner' };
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
            if (/author_account_id/.test(sql)) {
              assert.deepEqual(params, ['lost', 'owner']);
              assert.match(sql, /type = 'lost'[\s\S]+status = 'open' AND visibility = 'visible'/);
              return { rows: options.otherOwner ? []
                : [sessionCalls === 2 && options.editLost ? { description: 'Bài Lost đã sửa' } : lost] };
            }
            assert.match(sql, /type = 'found' AND status = 'open' AND visibility = 'visible'/);
            if (sql.includes('LIMIT')) return { rows: options.candidates ?? candidates };
            assert.deepEqual(params, [['b', 'a']]);
            return { rows: candidates.slice(0, 2)
              .filter(row => !options.hideFound || row.postId !== 'a')
              .map(row => ({ ...row, title: row.description, areaId: 'campus', occurredAt: new Date(0) })) };
          },
        }, account);
        return { status: 'allowed', value };
      } finally {
        inTransaction = false;
      }
    },
  };
  const rank = options.disabled ? undefined : async (description, gallery) => {
    rankCalls++;
    assert.equal(inTransaction, false);
    assert.equal(description, 'Ví da đen, liên hệ [đã che].');
    assert.deepEqual(gallery, candidates);
    if (options.fail) throw new Error('Service offline');
    return options.scores ?? [score('b', 0.96), score('a', 0.96), score('c', 0.61)];
  };
  await app.register(scope => registerMatchSuggestions(scope, identity, rank, 0.90));
  return { app, rankCalls: () => rankCalls };
}

test('ranks eligible Found posts, filters low scores and handles ties by ID', async t => {
  const { app, rankCalls } = await fixture(t);
  const response = await app.inject({ url, headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.json().items.map(item => item.candidatePostId), ['a', 'b']);
  assert.equal(response.json().items[0].occurredAt, '1970-01-01T00:00:00.000Z');
  assert.equal(rankCalls(), 1);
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

test('rechecks session, Lost text and Found visibility after scoring', async t => {
  for (const [options, status] of [[{ revoke: true }, 401], [{ editLost: true }, 409], [{ hideFound: true }, 200]]) {
    const { app } = await fixture(t, options);
    const response = await app.inject({ url, headers });
    assert.equal(response.statusCode, status);
    if (status === 200) assert.deepEqual(response.json().items.map(item => item.candidatePostId), ['b']);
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
