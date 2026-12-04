import { randomUUID } from 'expo-crypto';
import type { VerificationQuestions } from '../found-post-api';
import { OfflineError, reply, text, type Input } from './request';

const suggestions = [
  'Đồ vật có vết xước hay dấu mòn riêng ở vị trí nào?',
  'Ở mặt trong hoặc mặt dưới có dấu hiệu nào dễ nhận ra?',
  'Có bộ phận nào từng được sửa hoặc thay thế không? Hãy mô tả.',
];

export function readQuestions(input: Input): VerificationQuestions {
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 3) throw new OfflineError(400, 'questions');
  return input.questions.map(value => ({ questionId: randomUUID(), text: text(value, 'questions', 200) }));
}

export function suggestQuestions() {
  return reply(200, { source: 'categoryTemplate', questions: suggestions });
}
