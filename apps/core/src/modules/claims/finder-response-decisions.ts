import { randomUUID } from 'node:crypto';
import { beginReturn } from '../posts/post-returns.js';
import type { DraftContext } from '../posts/draft-http.js';
import { page, pagePosition } from '../pagination.js';
import { bodyRecord, DraftError } from '../posts/draft-policy.js';

const responseColumns = `r.response_id AS "responseId", r.post_id AS "postId",
      CASE WHEN i.held_by_return IS NOT NULL THEN 'held' ELSE i.status END AS status,
      (SELECT deadline_at FROM public.post_returns WHERE request_id = i.held_by_return) AS "heldUntil",
      i.end_reason AS "endReason",
      r.description, r.created_at AS "createdAt", r.updated_at AS "updatedAt",
      c.conversation_id AS "conversationId"`;
const responses = `public.finder_response_details r
    JOIN public.post_interactions i ON (i.interaction_kind, i.interaction_id, i.post_id)
      = ('response', r.response_id, r.post_id)
    JOIN public.posts p ON p.post_id = r.post_id
    LEFT JOIN public.claim_conversations c ON c.response_id = r.response_id`;

export async function readFinderResponse({ client, accountId }: DraftContext, postId: string, responseId: string) {
  if (!postId || !responseId || postId.includes('\0') || responseId.includes('\0')) throw new DraftError(400);
  const { rows: [response] } = await client.query(`
    SELECT ${responseColumns} FROM ${responses}
    WHERE r.post_id = $1 AND r.response_id = $2
      AND (i.sender_account_id = $3 OR (p.author_account_id = $3 AND i.author_readable))`, [postId, responseId, accountId]);
  if (!response) throw new DraftError(404);
  return { ...response, photos: [] };
}

export async function decideFinderResponse(context: DraftContext, postId: string, responseId: string, body: unknown) {
  const { decision } = bodyRecord(body, ['decision']);
  if (decision !== 'accept' && decision !== 'decline') throw new DraftError(400);
  const { client, accountId } = context;
  if (!postId || !responseId || postId.includes('\0') || responseId.includes('\0')) throw new DraftError(400);
  const { rows: [post] } = await client.query(`
    SELECT status FROM public.posts WHERE post_id = $1 AND type = 'lost' AND author_account_id = $2 FOR UPDATE`,
  [postId, accountId]);
  if (!post) throw new DraftError(404);
  const response = await readFinderResponse(context, postId, responseId);
  if (response.status === 'accepted' && decision === 'accept' || response.status === 'declined' && decision === 'decline') {
    return response;
  }
  const { rowCount } = await client.query(`
    SELECT 1 FROM public.post_interactions WHERE post_id = $1 AND status = 'accepted'`, [postId]);
  if (post.status !== 'open' || response.status !== 'pending' || rowCount) {
    throw new DraftError(409, undefined, 'FINDER_RESPONSE_DECISION_CONFLICT');
  }
  const accepted = decision === 'accept';
  const { rows: [{ at }] } = await client.query(`SELECT clock_timestamp()::timestamptz(3) AS at`);
  if (+at >= +context.expiresAt) throw new DraftError(401);
  await client.query(`
    WITH decided AS (
      UPDATE public.post_interactions
      SET status = $3
      WHERE post_id = $1 AND interaction_kind = 'response' AND status = 'pending'
        AND interaction_id = $2 AND held_by_return IS NULL
      RETURNING interaction_id, sender_account_id, status
    ), history AS (
      INSERT INTO public.post_interaction_events
        (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      SELECT gen_random_uuid()::text, 'response', interaction_id, $1, 'responseReviewed', $4 FROM decided
      RETURNING event_id, interaction_id
    ), updated AS (
      UPDATE public.finder_response_details r SET updated_at = $4
      FROM decided WHERE r.response_id = decided.interaction_id
    ), activity AS (
      INSERT INTO public.activity_notification_outbox (event, resource_id, recipient_account_id, created_at)
      SELECT 'finderResponseDecision', interaction_id, sender_account_id, $4 FROM decided
    )
    INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
    SELECT 'finderResponseDecision', $1, interaction_id, 'finderResponse', sender_account_id, $4, interaction_id
    FROM decided WHERE status IN ('rejected', 'declined')`,
  [postId, responseId, accepted ? 'accepted' : 'declined', at]);
  if (accepted) {
    const conversationId = randomUUID();
    await client.query(`INSERT INTO public.claim_conversations (conversation_id, response_id, post_id, updated_at)
      VALUES ($1, $2, $3, $4)`, [conversationId, responseId, postId, at]);
    await beginReturn(context, postId, 'response', responseId, conversationId, at);
  }
  return readFinderResponse(context, postId, responseId);
}

export async function listFinderResponses(context: DraftContext, postId: string | null,
  query: { cursor?: unknown; limit?: unknown }, secret: string) {
  const { client, accountId } = context;
  if (postId !== null) {
    if (!postId || postId.includes('\0')) throw new DraftError(400);
    const owner = await client.query(`
      SELECT 1 FROM public.posts WHERE post_id = $1 AND type = 'lost' AND author_account_id = $2`,
    [postId, accountId]);
    if (!owner.rowCount) throw new DraftError(404);
  }
  const position = pagePosition(query, secret, ['finderResponses', accountId, postId]);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<{ createdAt: Date; responseId: string }>(`
    SELECT ${responseColumns},
      to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
    FROM ${responses}
    WHERE CASE WHEN $1::text IS NULL THEN i.sender_account_id = $2
      ELSE r.post_id = $1 AND i.author_readable AND p.author_account_id = $2 END
      AND ($3::timestamptz IS NULL OR (r.created_at, r.response_id) < ($3, $4::text))
    ORDER BY r.created_at DESC, r.response_id DESC LIMIT $5`, [postId, accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows as Array<typeof rows[number] & { cursorAt: string }>, limit,
    ({ cursorAt, ...row }) => ({ ...row, photos: [] }), row => encode(row.cursorAt, row.responseId));
}
