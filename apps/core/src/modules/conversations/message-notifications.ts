import type { Pool } from 'pg';
import { cursorCodec, page, pagination } from '../pagination.js';
import type { DraftContext } from '../posts/draft-http.js';
import { DraftError } from '../posts/draft-policy.js';

export async function listMyNotifications(context: DraftContext, query: { cursor?: unknown; limit?: unknown }, secret: string) {
  const { client, accountId } = context;
  const params = pagination(query);
  if (!params) throw new DraftError(400);
  const { limit, cursor } = params;
  const scope = ['listMyNotifications', accountId, 'createdAt:notificationId:desc', limit];
  const oldCodec = cursorCodec(secret, scope);
  const newCodec = cursorCodec(secret, [...scope, 'source-v3']);
  const newer = cursor ? newCodec.decode(cursor) : undefined;
  const older = cursor && !newer ? oldCodec.decode(cursor) : undefined;
  if (cursor && !newer && !older) throw new DraftError(400);
  const after = newer ?? older;
  let afterId = after?.[1];
  let afterSource = '';
  if (newer && afterId) {
    try {
      const value: unknown = JSON.parse(Buffer.from(afterId, 'base64url').toString('utf8'));
      if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string' ||
          !value[0] || !['m', 'c', 'r', 'l'].includes(value[1])) throw new Error();
      [afterId, afterSource] = value;
    } catch { throw new DraftError(400); }
  }
  const { rows } = await client.query<{
    rawId: string; source: string; previousNotificationId: string | null; event: string;
    resourceId: string; createdAt: Date; read: boolean; postId: string | null; legacyEvent: string | null;
  }>(`
    WITH inbox AS NOT MATERIALIZED (
      SELECT notification_id, 'newMessage' AS event, message_id AS resource_id, created_at, NULL::text AS post_id, NULL::text AS legacy_event, 'm' AS source
      FROM public.message_notifications WHERE recipient_account_id = $1
      UNION ALL
      SELECT n.notification_id, 'newClaim', n.claim_id, n.created_at, c.post_id, NULL::text, 'c'
      FROM public.claim_notifications n JOIN public.claim_submissions c USING (claim_id)
      WHERE n.recipient_account_id = $1
      UNION ALL
      SELECT notification_id, 'returnReminder', request_id, created_at, post_id, NULL::text, 'r'
      FROM public.return_reminders WHERE recipient_id = $1
      UNION ALL
      SELECT notification_id::text, 'legacyReturnActivity', resource_id, created_at, post_id,
        CASE WHEN event IN ('returnSelected','returnInvitation','returnReminder24','returnReminder12',
          'returnCompleted','returnExpired','returnCancelledByFinder','returnCancelledByOwner',
          'itemHeld','itemReviewResumed','itemReturned','itemReturnExpired','itemClosed',
          'claimDecision','finderResponseDecision') THEN event ELSE 'other' END, 'l'
      FROM public.return_activity WHERE recipient_id = $1
    ), inbox_page AS (
      SELECT * FROM inbox
      WHERE $2::timestamptz IS NULL OR (created_at, notification_id, source) < ($2, $3::text, $5::text)
      ORDER BY created_at DESC, notification_id DESC, source DESC LIMIT $4
    )
    SELECT n.notification_id AS "rawId", n.source, n.event, n.resource_id AS "resourceId",
      n.created_at AS "createdAt", false AS read, n.post_id AS "postId", n.legacy_event AS "legacyEvent",
      CASE WHEN NOT EXISTS (
        SELECT FROM inbox other WHERE other.notification_id = n.notification_id AND other.source <> n.source
      ) THEN n.notification_id END AS "previousNotificationId"
    FROM inbox_page n ORDER BY n.created_at DESC, n.notification_id DESC, n.source DESC`,
  [accountId, after?.[0], afterId, limit + 1, afterSource]);
  return page(rows, limit, ({ rawId, source, postId, legacyEvent, ...row }) => ({
    ...row, notificationId: `${source}:${rawId}`,
    ...(postId ? { postId } : {}), ...(legacyEvent ? { legacyEvent } : {}),
  }), row => newCodec.encode(row.createdAt, Buffer.from(JSON.stringify([row.rawId, row.source])).toString('base64url')));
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
