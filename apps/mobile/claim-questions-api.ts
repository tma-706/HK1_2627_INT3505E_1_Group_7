import type { VerificationQuestions } from './found-post-api';
import { gateway } from './identity-api';

type ClaimQuestionsResult =
  | { kind: 'allowed'; questions: VerificationQuestions }
  | { kind: 'expired' | 'denied' | 'checkVisibility' };

export async function loadClaimQuestions(postId: string, token: string, signal: AbortSignal): Promise<ClaimQuestionsResult> {
  const response = await fetch(gateway(`posts/${encodeURIComponent(postId)}/claim-questions`), {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal,
  });

  if (response.status === 401) return { kind: 'expired' };
  if (response.status === 403) return { kind: 'denied' };
  if (response.status === 404 || response.status === 409) return { kind: 'checkVisibility' };
  if (response.status !== 200) throw new Error('Chưa kiểm tra được quyền nhận đồ.');

  const { questions } = await response.json() as { questions?: VerificationQuestions };
  if (!Array.isArray(questions) || questions.length < 1 || questions.length > 3
    || questions.some(question => !question || typeof question.questionId !== 'string' || !question.questionId
      || typeof question.text !== 'string' || !question.text.trim())
    || new Set(questions.map(question => question.questionId)).size !== questions.length) {
    throw new Error('Câu hỏi xác minh không hợp lệ.');
  }
  return { kind: 'allowed', questions };
}
