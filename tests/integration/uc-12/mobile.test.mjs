import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, userB, publishFound, foundInput, request } from '../shared/mobile-fixtures.mjs';

test('UC12 · Tìm theo từ khóa và ngày', async () => {
  const owner = await member(userA);
  const found = await publishFound(owner);
  const memberB = await member(userB);
  const query = new URLSearchParams({ type: 'found', q: foundInput.title, from: '2026-12-04T00:00:00Z', to: '2026-12-05T00:00:00Z' });
  const result = await request('posts?' + query, 200, { token: memberB });
  assert.deepEqual(result.items.map(item => item.postId), [found.postId]);
  query.set('q', foundInput.privateNote);
  assert.deepEqual((await request('posts?' + query, 200)).items, []);
});
