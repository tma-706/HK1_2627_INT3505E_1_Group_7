import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, request, action } from '../shared/mobile-fixtures.mjs';

test('UC04 · Lưu và đọc lại hồ sơ SQLite', async () => {
  const owner = await member(userA);
  const profile = await request('me/profile', 200, { token: owner });
  assert.equal(profile.email, userA.email);
  await action('me/profile', 200, owner, { displayName: 'A' }, 'PATCH');
  assert.equal((await request('me/profile', 200, { token: owner })).displayName, 'A');
});
