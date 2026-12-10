import type { Pool } from 'pg';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from '../posts/draft-http.js';
import { DraftError } from '../posts/draft-policy.js';

export async function listMyNotifications(context: DraftContext, query: { cursor?: unknown; limit?: unknown }, secret: string) {
  const { client, accountId } = context;
  const position = pagePosition(query, secret, ['listMyNotifications', accountId, 'createdAt:notificationId:desc']);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<{ createdAt: Date; notificationId: string }>(`
    SELECT notification_id AS "notificationId", event, resource_id AS "resourceId",
      created_at AS "createdAt", false AS read, post_id AS "postId"
    FROM (
      SELECT notification_id, 'newMessage' AS event, message_id AS resource_id, created_at, NULL::text AS post_id
      FROM public.message_notifications WHERE recipient_account_id = $1
      UNION ALL
      SELECT n.notification_id, 'newClaim', n.claim_id, n.created_at, c.post_id
      FROM public.claim_notifications n JOIN public.claim_submissions c USING (claim_id)
      WHERE n.recipient_account_id = $1
      UNION ALL
      SELECT notification_id, 'returnReminder', request_id, created_at, post_id
      FROM public.return_reminders WHERE recipient_id = $1
    ) notifications WHERE true
      AND ($2::timestamptz IS NULL OR (created_at, notification_id) < ($2, $3::text))
    ORDER BY created_at DESC, notification_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ postId, ...row }: typeof rows[number] & { postId?: string | null }) =>
    postId ? { ...row, postId } : row, row => encode(row.createdAt, row.notificationId));
}

export async function deliverReturnReminders(pool: Pool) {
  await pool.query('SELECT public.deliver_return_reminders()');
}

export async function deliverClaimNotifications(pool: Pool) {
  const { rowCount } = await pool.query(`
    WITH pending AS (
      SELECT resource_id, recipient_account_id
      FROM public.activity_notification_outbox WHERE event = 'newClaim'
      ORDER BY created_at, resource_id, recipient_account_id LIMIT 50
    ), drained AS (
      DELETE FROM public.activity_notification_outbox o USING pending p
      WHERE o.event = 'newClaim' AND (o.resource_id, o.recipient_account_id) = (p.resource_id, p.recipient_account_id)
      RETURNING o.resource_id, o.recipient_account_id, o.created_at
    )
    INSERT INTO public.claim_notifications (notification_id, claim_id, recipient_account_id, created_at)
    SELECT gen_random_uuid()::text, resource_id, recipient_account_id, created_at FROM drained
    ON CONFLICT (claim_id, recipient_account_id) DO NOTHING`);
  return rowCount ? 'delivered' : 'idle';
}

export async function deliverMessageNotifications(pool: Pool) {
  const { rowCount } = await pool.query(`
    WITH pending AS (
      SELECT event, resource_id, recipient_account_id
      FROM public.activity_notification_outbox WHERE event = 'newMessage'
      ORDER BY created_at, resource_id LIMIT 50
    ), drained AS (
      DELETE FROM public.activity_notification_outbox o USING pending p
      WHERE (o.event, o.resource_id, o.recipient_account_id) = (p.event, p.resource_id, p.recipient_account_id)
      RETURNING o.resource_id, o.recipient_account_id, o.created_at
    )
    INSERT INTO public.message_notifications (notification_id, message_id, recipient_account_id, created_at)
    SELECT gen_random_uuid()::text, resource_id, recipient_account_id, created_at FROM drained
    ON CONFLICT (message_id, recipient_account_id) DO NOTHING`);
  return rowCount ? 'delivered' : 'idle';
}
