import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { type Question } from './draft-policy.js';

type FoundPost = {
  author_account_id: string | null;
  status: string;
  visibility: string;
  first_claim_at: Date | null;
  verification_history_unresolved: boolean;
  verification_revision: string;
  description: string;
};

export async function foundPost(context: SessionContext, postId: string, access: 'author' | 'claimant',
  lock: 'read' | 'share' | 'write') {
  if (postId.includes('\0')) throw new OperationError(400);
  const author = access === 'author';
  const { rows: [post] } = await context.client.query<FoundPost>(`
    SELECT author_account_id, status, visibility, first_claim_at, verification_history_unresolved,
      verification_revision, description
    FROM public.posts WHERE post_id = $1 AND type = 'found'
    AND ${author ? 'author_account_id = $2' : 'author_account_id <> $2 AND visibility = \'visible\''}
    ${lock === 'write' ? 'FOR UPDATE' : lock === 'share' ? 'FOR SHARE' : ''}`, [postId, context.accountId]);
  if (!post) throw new OperationError(404);
  if (!author && post.status !== 'open') throw new OperationError(409, undefined, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');
  return post;
}

export function requireEditableQuestions(post: FoundPost) {
  if (post.first_claim_at) throw new OperationError(409, undefined, 'VERIFICATION_QUESTIONS_LOCKED');
  if (post.verification_history_unresolved) throw new OperationError(409);
}

export async function publishedQuestions(client: PoolClient, id: string) {
  const { rows } = await client.query<Question>(`
    SELECT question_id AS "questionId", text FROM public.published_verification_questions
    WHERE post_id = $1 ORDER BY position`, [id]);
  return rows;
}

export async function replacePublishedQuestions(client: PoolClient, id: string, texts: string[]) {
  const current = await publishedQuestions(client, id);
  if (current.length === texts.length && current.every((question, index) => question.text === texts[index])) return current;
  // Match by content, consuming each existing ID once even when questions repeat.
  const available = [...current];
  const updated = texts.map(text => {
    const index = available.findIndex(question => question.text === text);
    return index < 0 ? { questionId: randomUUID(), text } : available.splice(index, 1)[0];
  });
  await client.query('DELETE FROM public.published_verification_questions WHERE post_id = $1', [id]);
  for (const [index, question] of updated.entries()) {
    await client.query(`
      INSERT INTO public.published_verification_questions (post_id, position, question_id, text)
      VALUES ($1, $2, $3, $4)`, [id, index + 1, question.questionId, question.text]);
  }
  await client.query('UPDATE public.posts SET verification_revision = verification_revision + 1 WHERE post_id = $1', [id]);
  return updated;
}
