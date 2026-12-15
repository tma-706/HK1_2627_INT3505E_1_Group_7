import type { Pool } from 'pg';
import { eligibleFound } from '../matching/suggestion-posts.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { lostDeadline } from '../posts/lost-expiry.js';
import { page, pagePosition } from '../../shared/pagination.js';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';

export async function listMyNotifications(context: SessionContext, query: { cursor?: unknown; limit?: unknown; matchSuggestions?: unknown }, secret: string) {
  const { client, accountId } = context;
  const includeMatches = query.matchSuggestions === 'true';
  const position = pagePosition(query, secret, ['listMyNotifications', accountId, 'createdAt:notificationId:desc',
    ...(includeMatches ? ['matchSuggestion'] : [])]);
  if (!position) throw new OperationError(400);
  const { limit, after, encode } = position;
  await client.query("SELECT set_config('app.notification_recipient', $1, true)", [accountId]);
  if (includeMatches) await setFoundPostViewer(client, accountId);
  const { rows } = await client.query<{ createdAt: Date; notificationId: string }>(`
    SELECT n.notification_id AS "notificationId", n.event, COALESCE(n.claim_id, n.request_id, n.post_id) AS "resourceId",
      n.created_at AS "createdAt", false AS read, n.post_id AS "postId", n.hours AS "reminderHours",
      CASE WHEN p.author_account_id = $1 OR p.visibility = 'visible' THEN p.title END AS "postTitle",
      suggestion.title AS "suggestionTitle"
    FROM public.notifications n JOIN public.posts p ON p.post_id = n.post_id
    LEFT JOIN LATERAL (
      SELECT p.title FROM public.posts p WHERE p.post_id=n.suggested_found_post_id AND ${eligibleFound('$1')}
    ) suggestion ON $5 AND p.status='open' AND p.visibility='visible'
      AND ${lostDeadline('p')} > statement_timestamp()
    WHERE n.recipient_account_id = $1 AND (
      ($5 AND n.event = 'matchSuggestion' AND p.author_account_id = $1)
      OR n.event = 'returnReminder' OR (n.event = 'newClaim' AND p.author_account_id = $1)
      OR (n.event = 'claimDecision' AND EXISTS (
        SELECT FROM public.post_interactions i WHERE i.claim_id = n.claim_id AND i.post_id = n.post_id
          AND i.sender_account_id = $1)))
      AND ($2::timestamptz IS NULL OR (n.created_at, n.notification_id) < ($2, $3::text))
    ORDER BY n.created_at DESC, n.notification_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1, includeMatches]);
  return page(rows, limit, ({ postTitle, reminderHours, suggestionTitle, ...row }: typeof rows[number] & {
    postTitle?: string | null;
    suggestionTitle?: string | null; reminderHours?: 24 | 48 | null;
  }) => ({ ...row, ...(postTitle && { postTitle }), ...(reminderHours && { reminderHours }), ...(suggestionTitle && { suggestionTitle }) }),
  row => encode(row.createdAt, row.notificationId));
}

export async function deliverReturnReminders(pool: Pool) {
  await pool.query('SELECT public.deliver_return_reminders()');
}
