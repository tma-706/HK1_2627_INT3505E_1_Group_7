import assert from 'node:assert/strict';
import { test } from 'node:test';
import { member, userA, prepareFoundDraft, action, request } from '../shared/mobile-fixtures.mjs';

test('UC25 · Gợi ý mẫu giữ nguyên câu hỏi đến khi người dùng chọn', async () => {
  const owner = await member(userA);
  const draftPath = await prepareFoundDraft(owner);
  const result = await action(draftPath + '/verification-question-suggestions', 200, owner);
  assert.ok(result.questions.length >= 3);
  assert.equal((await request(draftPath, 200, { token: owner })).verificationQuestions[0].text, '?');
});
