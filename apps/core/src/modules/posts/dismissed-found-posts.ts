import type { PoolClient } from 'pg';
import { OperationError } from '../../shared/operation-error.js';
import type { SessionContext } from '../../shared/session-context.js';

export function setFoundPostViewer(client: PoolClient, accountId: string) {
  return client.query("SELECT set_config('app.found_post_viewer', $1, true)", [accountId]);
}

// Call only inside a transaction scoped to the current viewer.
export function isDismissed(postId: string) {
  return `EXISTS (SELECT 1 FROM public.dismissed_found_posts dismissed
    WHERE dismissed.found_post_id = ${postId})`;
}

export async function dismissFoundPost({ client, accountId }: SessionContext, postId: string) {
  await setFoundPostViewer(client, accountId);
  const { rows: [post] } = await client.query(`SELECT post_id FROM public.posts
    WHERE post_id = $1 AND type = 'found' AND author_account_id IS DISTINCT FROM $2
      AND ((status = 'open' AND visibility = 'visible') OR ${isDismissed('posts.post_id')}) FOR UPDATE`,
  [postId, accountId]);
  if (!post) throw new OperationError(404);

  await client.query(`INSERT INTO public.dismissed_found_posts (account_id, found_post_id)
    VALUES ($1, $2) ON CONFLICT DO NOTHING`, [accountId, postId]);
}

export async function restoreFoundPost({ client, accountId }: SessionContext, postId: string) {
  await setFoundPostViewer(client, accountId);
  await client.query(`SELECT post_id FROM public.posts WHERE post_id=$1 AND type='found' FOR UPDATE`, [postId]);
  await client.query('DELETE FROM public.dismissed_found_posts WHERE account_id = $1 AND found_post_id = $2',
    [accountId, postId]);
}
