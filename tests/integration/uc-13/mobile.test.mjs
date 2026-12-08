import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, userB, publishFound, foundInput, request } from '../shared/mobile-fixtures.mjs';

test('UC13 · Bản chi tiết công khai loại dữ liệu riêng', async () => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  const memberB = await member(userB);
  const guest = await request('posts/' + found.postId, 200);
  assert.deepEqual(await request('posts/' + found.postId, 200, { token: memberB }), guest);
  assert.equal(guest.title, foundInput.title);
  for (const key of ['location', 'privateNote', 'verificationQuestions']) assert.ok(!(key in guest));
});
