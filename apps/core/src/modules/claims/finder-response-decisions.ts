import { randomUUID } from 'node:crypto';
import type { DraftContext } from '../posts/draft-http.js';
import { bodyRecord, DraftError } from '../posts/draft-policy.js';

export async function readFinderResponse({ client, accountId }: DraftContext, postId: string, responseId: string) {
  if (!postId || !responseId || postId.includes('\0') || responseId.includes('\0')) throw new DraftError(400);
  const { rows: [response] } = await client.query(`
    SELECT r.response_id AS "responseId", r.post_id AS "postId", i.status,
      r.description, r.created_at AS "createdAt", r.updated_at AS "updatedAt",
      c.conversation_id AS "conversationId"
    FROM public.finder_response_details r
    JOIN public.post_interactions i ON (i.interaction_kind, i.interaction_id, i.post_id)
      = ('response', r.response_id, r.post_id)
    JOIN public.posts p ON p.post_id = r.post_id
    LEFT JOIN public.claim_conversations c ON c.response_id = r.response_id AND i.status = 'accepted'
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
  const { rowCount } = await client.query(`
    SELECT 1 FROM public.post_interactions WHERE post_id = $1 AND status = 'accepted'`, [postId]);
  if (post.status !== 'open' || response.status !== 'pending' || rowCount) {
    throw new DraftError(409, undefined, 'FINDER_RESPONSE_DECISION_CONFLICT');
  }
  const accepted = decision === 'accept';
  const { rows: [{ at }] } = await client.query(`SELECT clock_timestamp()::timestamptz(3) AS at`);
  await client.query(`
    WITH decided AS (
      UPDATE public.post_interactions
      SET status = CASE WHEN interaction_id = $2 THEN $3 ELSE 'superseded' END
      WHERE post_id = $1 AND interaction_kind = 'response' AND status = 'pending'
        AND (interaction_id = $2 OR $4)
      RETURNING interaction_id, sender_account_id, status
    ), history AS (
      INSERT INTO public.post_interaction_events
        (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      SELECT gen_random_uuid()::text, 'response', interaction_id, $1, 'responseReviewed', $5 FROM decided
      RETURNING event_id, interaction_id
    ), updated AS (
      UPDATE public.finder_response_details r SET updated_at = $5
      FROM decided WHERE r.response_id = decided.interaction_id
    ), activity AS (
      INSERT INTO public.activity_notification_outbox (event, resource_id, recipient_account_id, created_at)
      SELECT 'finderResponseDecision', interaction_id, sender_account_id, $5 FROM decided
    )
    INSERT INTO public.push_events (event_id, recipient_id, event_type)
    SELECT history.event_id::uuid, decided.sender_account_id,
      CASE decided.status WHEN 'accepted' THEN 'finderResponseAccepted' ELSE 'finderResponseDecision' END
    FROM history JOIN decided USING (interaction_id)
    ON CONFLICT DO NOTHING`,
  [postId, responseId, accepted ? 'accepted' : 'declined', accepted, at]);
  if (accepted) {
    await client.query(`INSERT INTO public.claim_conversations (conversation_id, response_id, post_id, updated_at)
      VALUES ($1, $2, $3, $4)`, [randomUUID(), responseId, postId, at]);
  }
  return readFinderResponse(context, postId, responseId);
}
