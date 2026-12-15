import { OperationError } from '../../shared/operation-error.js';
import type { SessionContext } from '../../shared/session-context.js';

export const lostSearchWindow = 14 * 24 * 60 * 60 * 1000;

export function lostDeadline(alias: string) {
  return `COALESCE(${alias}.lost_renewed_until, ${alias}.occurred_at + interval '336 hours')`;
}

export async function renewLostSearch({ client, accountId }: SessionContext, postId: string) {
  const { rows: [post] } = await client.query<{ status: string; visibility: string }>(`
    SELECT status, visibility FROM public.posts
    WHERE post_id=$1 AND type='lost' AND author_account_id=$2 FOR UPDATE`, [postId, accountId]);
  if (!post) throw new OperationError(404);
  if (post.status !== 'open' || post.visibility !== 'visible') throw new OperationError(409);
  // An already active search keeps its deadline, including a retry after a lost response.
  const { rows: [renewed] } = await client.query<{ lostSearchExpiresAt: Date }>(`
    UPDATE public.posts p SET lost_renewed_until=statement_timestamp() + interval '336 hours'
    WHERE p.post_id=$1 AND ${lostDeadline('p')} <= statement_timestamp()
    RETURNING p.lost_renewed_until AS "lostSearchExpiresAt"`, [postId]);
  if (renewed) return renewed;
  const { rows: [current] } = await client.query<{ lostSearchExpiresAt: Date }>(`
    SELECT ${lostDeadline('p')} AS "lostSearchExpiresAt" FROM public.posts p WHERE p.post_id=$1`, [postId]);
  return current;
}
