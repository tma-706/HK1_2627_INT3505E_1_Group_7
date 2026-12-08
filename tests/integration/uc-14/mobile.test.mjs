import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, publishFound, foundInput, request, share, storage } from '../shared/mobile-fixtures.mjs';

test('UC14 · Chuyển đúng dữ liệu và ảnh tổng hợp vào trình chia sẻ', async (t) => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  const post = await request('posts/' + found.postId, 200);
  const nativeShare = t.mock.fn();
  await share.createOfflinePostShare(async () => 'card', nativeShare)(post);
  assert.equal(nativeShare.mock.callCount(), 1);
  const [title, details, photos, card] = nativeShare.mock.calls[0].arguments;
  assert.equal(title, foundInput.title);
  assert.ok(!details.includes(foundInput.privateNote));
  assert.deepEqual(photos, ['file:///synthetic-processed.jpg', 'file:///synthetic-processed-2.jpg']);
  assert.equal(card, true);

  const individual = t.mock.fn();
  await share.createOfflinePostShare(async () => 'photos', individual)(post);
  assert.deepEqual(individual.mock.calls[0].arguments, [title, details, photos, false]);

  const cancelled = t.mock.fn();
  await share.createOfflinePostShare(async () => undefined, cancelled)(post);
  assert.equal(cancelled.mock.callCount(), 0);

  // A historical public row without photos still reaches the Android text share handoff.
  storage.offlineDb().runSync("UPDATE posts SET data = json_set(data, '$.photos', json('[]')) WHERE id = ?", found.postId);
  const textPost = await request('posts/' + found.postId, 200);
  const textShare = t.mock.fn();
  const unusedChoice = t.mock.fn();
  await share.createOfflinePostShare(unusedChoice, textShare)(textPost);
  assert.equal(unusedChoice.mock.callCount(), 0);
  assert.equal(textShare.mock.callCount(), 1);
  assert.equal(textShare.mock.calls[0].arguments[0], textPost.title);
  assert.deepEqual(textShare.mock.calls[0].arguments.slice(2), [[], false]);
});
