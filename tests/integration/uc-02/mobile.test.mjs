import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identity, userA, action, login, request } from '../shared/mobile-fixtures.mjs';

test('UC02 · Đăng nhập và thu hồi phiên SQLite', async () => {
  assert.equal((await identity.register(userA, new AbortController().signal)).status, 201);
  await action('auth/sessions', 401, undefined, { ...userA, password: 'wrong' });
  const token = await login(userA);
  await request('me/profile', 200, { token });
  await request('auth/sessions/current', 204, { token, method: 'DELETE' });
  await request('me/profile', 401, { token });
  assert.notEqual(await login(userA), token);
});
