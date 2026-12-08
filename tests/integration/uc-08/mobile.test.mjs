import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, userB, publishFound, request } from '../shared/mobile-fixtures.mjs';

test('UC08 · Đọc danh sách chính chủ và từ chối phiên ngoài quyền', async () => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  const ownerPage = await request('me/posts?type=found', 200, { token: owner });
  assert.deepEqual(ownerPage.items.map(item => item.postId), [found.postId]);
  const memberB = await member(userB);
  assert.deepEqual((await request('me/posts?type=found', 200, { token: memberB })).items, []);
  await request('me/posts/' + found.postId, 404, { token: memberB });
});
