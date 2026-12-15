import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSemanticWorker } from '../../../apps/core/dist/modules/matching/semantic-worker.js';
import { rankCandidates } from '../../../apps/core/dist/modules/matching/semantic-suggestions.js';
import { lostSearchWindow, renewLostSearch } from '../../../apps/core/dist/modules/posts/lost-expiry.js';
import { scriptedDb } from '../../support/scripted-db.mjs';

const deadline = new Date('2026-12-29T07:00:00Z');
const lost = { accountId: 'owner', postId: 'lost', categoryId: 'wallet', title: 'Ví bị mất', description: 'Ví nâu' };
const found = { postId: 'found', categoryId: 'wallet', title: 'Ví nhặt được', privateNote: 'Ví nâu', description: '' };
const other = { ...found, postId: 'other' };
const job = { event_id: 'job', post_id: 'found', attempts: 1, after_lost_id: null };

test('worker sends text, image, time and location and applies the threshold to the combined score', async () => {
  const context = new Map([
    ['lost', { occurredAt: deadline, occurredUntil: null, latitude: 21, longitude: 105, radius: 500, photoKey: 'lost.webp' }],
    ['found', { occurredAt: deadline, occurredUntil: null, latitude: 21, longitude: 105, radius: null, photoKey: 'found.webp' }],
    ['other', { occurredAt: new Date(+deadline + 72 * 60 * 60 * 1000), occurredUntil: null, latitude: 22, longitude: 105, radius: null, photoKey: null }],
  ]);
  const matcher = {
    minScore: 0.85,
    async rank(query, candidates) {
      assert.equal(query.latitude, 21);
      assert.equal(query.longitude, 105);
      assert.equal(query.radiusM, 500);
      assert.equal(query.occurredAt, deadline);
      assert.equal(candidates[0].occurredAt, deadline);
      assert.equal(candidates[0].longitude, 105);
      for (const post of [query, candidates[0]]) {
        assert.equal(Buffer.from(post.imageBase64, 'base64').toString('ascii', 8, 12), 'WEBP');
        assert.ok(!('photoKey' in post));
      }
      assert.equal(query.title, lost.title);
      assert.equal(query.description, lost.description);
      assert.equal(candidates[0].title, found.title);
      assert.equal(candidates[0].description, found.privateNote);
      return [
        { candidatePostId: 'found', score: 0.8 },
        { candidatePostId: 'other', score: 0.98 },
      ];
    },
  };
  const { scores } = await rankCandidates(matcher, lost, [found, other], context, {
    readAvatar: async () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
  });
  assert.deepEqual(scores.map(item => item.candidatePostId), ['found']);
  assert.ok(Math.abs(scores[0].score - 0.86) < 1e-12);
});

test('Lost renewal is scoped to an open owned post and a replay keeps the new deadline', async () => {
  assert.equal(lostSearchWindow, 336 * 60 * 60 * 1000);
  const db = scriptedDb(
    { sql: /author_account_id=\$2 FOR UPDATE/, rows: [{ status: 'open', visibility: 'visible' }], check: args => {
      assert.deepEqual(args, ['lost', 'owner']);
    } },
    { sql: /lost_renewed_until=statement_timestamp\(\) \+ interval '336 hours'.*occurred_at \+ interval '336 hours'/ },
    { sql: /SELECT COALESCE/, rows: [{ lostSearchExpiresAt: deadline }] },
  );
  assert.deepEqual(await renewLostSearch({ client: db, accountId: 'owner' }, 'lost'), { lostSearchExpiresAt: deadline });
  db.assertDone();

  const closed = scriptedDb({ sql: /FOR UPDATE/, rows: [{ status: 'closed', visibility: 'visible' }] });
  await assert.rejects(renewLostSearch({ client: closed, accountId: 'owner' }, 'lost'), { status: 409 });
  closed.assertDone();
});

const contextRows = [lost, found, other].map(({ postId }) => ({
  postId, occurredAt: deadline, occurredUntil: null, latitude: null, longitude: null, radius: null, photoKey: null,
}));

test('reverse matching checkpoints the Lost scan and only notifies for the triggering Found', async () => {
  const db = scriptedDb(
    { sql: /SKIP LOCKED/, rows: [job] },
    { sql: /SELECT type FROM public.posts/, rows: [{ type: 'found' }] },
    { sql: /lost_renewed_until.*ORDER BY p.post_id/, rows: [lost] },
    { sql: /^BEGIN$/ },
    { sql: /set_config/, check: args => assert.deepEqual(args, ['owner']) },
    { sql: /LIMIT \$3/, rows: [found, other] },
    { sql: /published_post_locations/, rows: contextRows },
    { sql: /^COMMIT$/ },
    { sql: /^BEGIN$/ },
    { sql: /after_lost_id=\$3.*lease_until > clock_timestamp/, rowCount: 1 },
    { sql: /published_post_locations/, rows: contextRows },
    { sql: /author_account_id=\$2.*lost_renewed_until/, rows: [lost] },
    { sql: /set_config/ },
    { sql: /post_id=ANY/, rows: [found, other] },
    { sql: /notify_match_suggestion/, check: args => assert.deepEqual(args, ['lost', ['found']]) },
    { sql: /^COMMIT$/ },
    { sql: /delivery_status=\$3/, rowCount: 1 },
  );
  const matcher = { minScore: 0.9, rank: async (query, candidates) => {
    assert.equal(query.title, lost.title);
    assert.equal(query.occurredAt, deadline);
    return candidates.map(item => ({ candidatePostId: item.postId, score: 0.95 }));
  } };
  assert.equal(await createSemanticWorker(db, matcher)(), 'completed');
  db.assertDone();
});

test('matcher failure releases the job for retry before advancing the checkpoint', async () => {
  const db = scriptedDb(
    { sql: /SKIP LOCKED/, rows: [job] },
    { sql: /SELECT type FROM public.posts/, rows: [{ type: 'found' }] },
    { sql: /lost_renewed_until.*ORDER BY p.post_id/, rows: [lost] },
    { sql: /^BEGIN$/ },
    { sql: /set_config/ },
    { sql: /LIMIT \$3/, rows: [found] },
    { sql: /published_post_locations/, rows: contextRows },
    { sql: /^COMMIT$/ },
    { sql: /CASE WHEN attempts >= 4.*next_attempt_at/, rows: [{ delivery_status: 'queued' }] },
  );
  const matcher = { minScore: 0.9, rank: async () => { throw new Error('Matcher unavailable'); } };
  assert.equal(await createSemanticWorker(db, matcher)(), 'queued');
  db.assertDone();
});
