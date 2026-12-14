import type { PoolClient } from 'pg';
import { lostDeadline } from '../posts/lost-expiry.js';
import { OperationError } from '../operation-error.js';
import { isDismissed } from '../posts/dismissed-found-posts.js';

export type Snapshot = { postId: string; categoryId: string; title: string; description: string };
export const snapshotColumns = 'post_id AS "postId", category_id AS "categoryId", title, description';
export async function ownOpenLost(client: PoolClient, accountId: string, postId: string) {
  const { rows: [post] } = await client.query<Snapshot>(`SELECT ${snapshotColumns} FROM public.posts p
    WHERE p.post_id=$1 AND p.author_account_id=$2 AND p.type='lost' AND p.status='open' AND p.visibility='visible'
      AND ${lostDeadline('p')} > statement_timestamp()`, [postId, accountId]);
  if (!post) throw new OperationError(404);
  return post;
}

export function eligibleFound(account: string) {
  return `p.type='found' AND p.status='open' AND p.visibility='visible'
    AND p.author_account_id IS DISTINCT FROM ${account}
    AND NOT ${isDismissed('p.post_id')}
    AND NOT EXISTS (
      SELECT 1 FROM public.post_interactions winner
      WHERE winner.post_id=p.post_id AND winner.status IN ('approved','accepted')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.post_interactions claim
      WHERE claim.post_id=p.post_id AND claim.interaction_kind='claim'
        AND claim.sender_account_id=${account} AND claim.status IN ('pending','rejected')
    )`;
}
