import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftText, maskText, publishableText } from '../../../packages/post-rules/post-text.ts';

test('UC-05 and UC-06 validate text boundaries by Unicode code points', () => {
  const title = '🎒'.repeat(100);
  const description = 'đ'.repeat(2000);
  assert.equal(publishableText(title, description), true);
  assert.equal(publishableText(title + '🎒', description), false);
  assert.equal(publishableText(title, description + 'đ'), false);
  assert.equal(publishableText(title, ' \n '), false);
  assert.equal(draftText('', 0, 100), true);
  assert.equal(draftText('Ví\0da', 1, 100), false);
});

test('UC-23 masks contact details and accepts the reviewed public text', () => {
  const title = 'Ví tại A1';
  const source = 'Đồ vật ở A1. Email test@example.test, số +84 900 000 000, xem https://example.test/vi';
  const reviewed = 'Đồ vật ở A1. Email [đã che], số [đã che], xem [đã che]';
  assert.equal(maskText(source), reviewed);
  assert.equal(maskText(reviewed), reviewed);
  assert.equal(publishableText(title, source), false);
  assert.equal(publishableText('test@example.test', reviewed), false);
  assert.equal(publishableText(title, reviewed), true);
});
