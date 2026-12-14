import type { Pool } from 'pg';
import { page, pagePosition } from '../pagination.js';
import type { SessionContext } from '../session-context.js';
import { OperationError } from '../operation-error.js';

export async function listMyNotifications(context: SessionContext, query: { cursor?: unknown; limit?: unknown }, secret: string) {
  const { client, accountId } = context;
  const position = pagePosition(query, secret, ['listMyNotifications', accountId, 'createdAt:notificationId:desc']);
  if (!position) throw new OperationError(400);
  const { limit, after, encode } = position;
  await client.query("SELECT set_config('app.notification_recipient', $1, true)", [accountId]);
  const { rows } = await client.query<{ createdAt: Date; notificationId: string }>(`
    SELECT n.notification_id AS "notificationId", n.event, COALESCE(n.claim_id, n.request_id) AS "resourceId",
      n.created_at AS "createdAt", false AS read, n.post_id AS "postId", n.hours AS "reminderHours",
      CASE WHEN p.author_account_id = $1 OR p.visibility = 'visible' THEN p.title END AS "postTitle"
    FROM public.notifications n JOIN public.posts p ON p.post_id = n.post_id
    WHERE n.recipient_account_id = $1 AND (
      n.event = 'returnReminder' OR (n.event = 'newClaim' AND p.author_account_id = $1)
      OR (n.event = 'claimDecision' AND EXISTS (
        SELECT FROM public.post_interactions i WHERE i.claim_id = n.claim_id AND i.post_id = n.post_id
          AND i.sender_account_id = $1)))
      AND ($2::timestamptz IS NULL OR (n.created_at, n.notification_id) < ($2, $3::text))
    ORDER BY n.created_at DESC, n.notification_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ postTitle, reminderHours, ...row }: typeof rows[number] & {
    postTitle?: string | null; reminderHours?: 24 | 48 | null;
  }) => ({ ...row, ...(postTitle && { postTitle }), ...(reminderHours && { reminderHours }) }),
  row => encode(row.createdAt, row.notificationId));
}

export async function deliverReturnReminders(pool: Pool) {
  await pool.query('SELECT public.deliver_return_reminders()');
}
