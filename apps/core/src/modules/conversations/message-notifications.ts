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
      created_at AS "createdAt", false AS read, post_id AS "postId", title AS "postTitle", hours AS "reminderHours"
    FROM (
      SELECT n.notification_id, 'newClaim' AS event, n.claim_id AS resource_id, n.created_at, c.post_id, p.title,
        NULL::integer AS hours
      FROM public.claim_notifications n JOIN public.claim_submissions c USING (claim_id)
      JOIN public.posts p ON p.post_id = c.post_id
      WHERE n.recipient_account_id = $1 AND p.author_account_id = $1
      UNION ALL
      SELECT 'response:' || r.response_id, 'newFinderResponse', r.response_id, r.created_at, r.post_id, p.title, NULL
      FROM public.finder_response_details r JOIN public.posts p ON p.post_id = r.post_id
      JOIN public.post_interactions i ON (i.interaction_kind, i.interaction_id, i.post_id)
        = ('response', r.response_id, r.post_id)
      WHERE p.author_account_id = $1 AND i.author_readable
      UNION ALL
      SELECT r.notification_id, 'returnReminder', r.request_id, r.created_at, r.post_id,
        CASE WHEN p.author_account_id = $1 OR p.visibility = 'visible' THEN p.title END, r.hours
      FROM public.return_reminders r JOIN public.posts p ON p.post_id = r.post_id WHERE r.recipient_id = $1
    ) notifications WHERE true
      AND ($2::timestamptz IS NULL OR (created_at, notification_id) < ($2, $3::text))
    ORDER BY created_at DESC, notification_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ postTitle, reminderHours, ...row }: typeof rows[number] & {
    postTitle?: string | null; reminderHours?: 24 | 48 | null;
  }) => ({ ...row, ...(postTitle && { postTitle }), ...(reminderHours && { reminderHours }) }),
  row => encode(row.createdAt, row.notificationId));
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
