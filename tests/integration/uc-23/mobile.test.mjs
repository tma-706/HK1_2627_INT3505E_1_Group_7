import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, userB, publishFound, foundInput, request } from '../shared/mobile-fixtures.mjs';

test('UC23 · Che email công khai và giữ ghi chú riêng chính chủ', async () => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  const publicPost = await request('posts/' + found.postId, 200);
  assert.match(publicPost.description, /\[đã che\]/);
  assert.ok(!publicPost.description.includes(userB.email));
  assert.ok(!('privateNote' in publicPost));
  assert.equal((await request('me/posts/' + found.postId, 200, { token: owner })).privateNote, foundInput.privateNote);
});
