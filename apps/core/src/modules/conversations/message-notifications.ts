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
      created_at AS "createdAt", false AS read, post_id AS "postId", target, target_id AS "targetId", recipient_role AS "recipientRole"
    FROM (
      SELECT n.notification_id, 'newMessage' AS event, n.message_id AS resource_id,
        n.created_at, c.post_id, 'conversation' AS target, m.conversation_id AS target_id, NULL::text AS recipient_role
      FROM public.message_notifications n
      JOIN public.conversation_messages m USING (message_id)
      JOIN public.claim_conversations c USING (conversation_id)
      WHERE n.recipient_account_id = $1
      UNION ALL
      SELECT n.notification_id, 'returnReminder', n.request_id, n.created_at, n.post_id, 'conversation', c.conversation_id, NULL::text
      FROM public.return_reminders n JOIN public.post_returns r USING (request_id)
      JOIN public.claim_conversations c ON c.post_id = r.post_id AND
        (r.interaction_kind = 'claim' AND c.claim_id = r.interaction_id
          OR r.interaction_kind = 'response' AND c.response_id = r.interaction_id)
      WHERE n.recipient_id = $1
      UNION ALL
      SELECT a.notification_id::text, event, resource_id, a.created_at, a.post_id, target, NULL::text,
        CASE WHEN a.target = 'conversation' AND r.request_id IS NOT NULL THEN
          CASE WHEN (r.interaction_kind = 'claim') = ($1 = p.author_account_id) THEN 'finder' ELSE 'owner' END
        END
      FROM public.return_activity a JOIN public.posts p ON p.post_id = a.post_id
      LEFT JOIN public.post_returns r ON r.request_id = a.dedupe_key
      WHERE a.recipient_id = $1
    ) notifications WHERE true
      AND ($2::timestamptz IS NULL OR (created_at, notification_id) < ($2, $3::text))
    ORDER BY created_at DESC, notification_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ postId, targetId, recipientRole, ...row }: typeof rows[number] & {
    postId?: string | null; targetId?: string | null; recipientRole?: string | null;
  }) => ({ ...row, ...(postId && { postId }), ...(targetId && { targetId }), ...(recipientRole && { recipientRole }) }),
  row => encode(row.createdAt, row.notificationId));
}

export async function deliverReturnReminders(pool: Pool) {
  await pool.query('SELECT public.deliver_return_reminders()');
  return 'idle';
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
