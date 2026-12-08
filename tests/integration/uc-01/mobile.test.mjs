import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identity, userA, userB } from '../shared/mobile-fixtures.mjs';

test('UC01 · Đăng ký SQLite và email trùng', async () => {
  const signal = new AbortController().signal;
  assert.equal((await identity.register(userA, signal)).status, 201);
  assert.equal((await identity.register({ ...userA, email: userA.email.toUpperCase() }, signal)).status, 409);
  assert.equal((await identity.register(userB, signal)).status, 201);
});
