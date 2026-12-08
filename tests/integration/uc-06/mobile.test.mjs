import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, userB, prepareFoundDraft, prepareFoundPublication, action, request } from '../shared/mobile-fixtures.mjs';

test('UC06 · Xuất bản bài Found với hai ảnh và chặn truy cập upload riêng', async () => {
  const owner = await member(userA);
  const draftPath = await prepareFoundDraft(owner);
  const missing = await action(draftPath + '/publications', 422, owner, {});
  assert.equal(missing.code, 'PHOTO_REQUIRED');
  const review = await prepareFoundPublication(owner, draftPath);
  const found = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  const retry = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  assert.equal(retry.postId, found.postId);
  assert.equal(found.status, 'open');
  assert.deepEqual(found.photos.map(photo => photo.url), ['file:///synthetic-processed.jpg', 'file:///synthetic-processed-2.jpg']);
  const memberB = await member(userB);
  await request('uploads/ready-photo', 404, { token: memberB });
});
