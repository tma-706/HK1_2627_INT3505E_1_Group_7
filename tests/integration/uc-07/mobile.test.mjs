import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, foundInput, prepareFoundPublication, action, request } from '../shared/mobile-fixtures.mjs';

test('UC07 · Thiết lập câu hỏi ở nháp và bài Found', async () => {
  const owner = await member(userA);
  const draft = await action('post-drafts', 201, owner, foundInput);
  const draftPath = 'post-drafts/' + draft.draftId;
  await action(draftPath + '/verification-questions', 400, owner, { questions: [] }, 'PUT');
  const result = await action(draftPath + '/verification-questions', 200, owner, { questions: ['?'] }, 'PUT');
  assert.equal(result.questions[0].text, '?');
  const review = await prepareFoundPublication(owner, draftPath);
  const found = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  const path = 'posts/' + found.postId + '/verification-questions';
  await action(path, 200, owner, { questions: ['Chi tiết riêng?'] }, 'PUT');
  const { questions } = await request(path, 200, { token: owner });
  assert.deepEqual(questions.map(question => question.text), ['Chi tiết riêng?']);
  await request(path, 401);
});
