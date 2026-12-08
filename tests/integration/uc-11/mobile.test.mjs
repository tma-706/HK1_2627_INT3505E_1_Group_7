import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, publishFound, publishLost, request } from '../shared/mobile-fixtures.mjs';

test('UC11 · Bảng tin SQLite chỉ hiển thị Found', async () => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  await publishLost(owner);
  const result = await request('posts?type=found', 200);
  assert.equal(result.items[0].postId, found.postId);
  assert.ok(result.items.some(item => item.postId === 'fixture-found-keys'));
  assert.ok(result.items.every(item => item.type === 'found'));
});
