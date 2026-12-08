import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, lostInput, action, request } from '../shared/mobile-fixtures.mjs';

test('UC05 · Đăng Lost riêng tư và xác nhận lặp', async () => {
  const owner = await member(userA);
  const draft = await action('post-drafts', 201, owner, lostInput);
  const target = 'post-drafts/' + draft.draftId + '/publications';
  const lost = await action(target, 201, owner, {});
  assert.equal((await action(target, 201, owner, {})).postId, lost.postId);
  assert.equal((await request('me/posts/' + lost.postId, 200, { token: owner })).type, 'lost');
  await request('posts/' + lost.postId, 404);
});
