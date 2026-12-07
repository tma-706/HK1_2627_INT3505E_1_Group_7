import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from '../posts/draft-http.js';
import { bodyRecord, DraftError } from '../posts/draft-policy.js';
import { foundPost } from '../posts/published-questions.js';
import { claimColumns, readVerificationClaim, submittedClaims } from './verification-claims.js';

type ClaimSummary = {
  claimId: string;
  postId: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  cursorAt: string;
};
type ClaimQuery = { cursor?: unknown; limit?: unknown; role?: unknown };

// pg maps timestamps to millisecond Date values. Keep the full database sort key in the cursor.
const cursorColumn = `to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"`;

export async function listPostClaims(context: DraftContext, postId: string, query: ClaimQuery, secret: string) {
  await foundPost(context, postId, 'author', 'share');
  const position = pagePosition(query, secret, ['listPostClaims', context.accountId, postId, 'createdAt:claimId:desc']);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await context.client.query<ClaimSummary>(`
    SELECT ${claimColumns}, ${cursorColumn} FROM ${submittedClaims}
    WHERE c.post_id = $1 AND i.author_readable
      AND ($2::timestamptz IS NULL OR (c.created_at, c.claim_id) < ($2, $3::text))
    ORDER BY c.created_at DESC, c.claim_id DESC LIMIT $4`, [postId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ cursorAt, ...row }) => row, row => encode(row.cursorAt, row.claimId));
}

export async function listMyClaims({ client, accountId }: DraftContext, query: ClaimQuery, secret: string) {
  const { role } = query;
  if (role !== undefined && role !== 'sent' && role !== 'received') throw new DraftError(400);
  const position = pagePosition(query, secret, ['listMyClaims', accountId, role ?? null, 'createdAt:claimId:desc']);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<ClaimSummary & { role: 'sent' | 'received' }>(`
    SELECT ${claimColumns}, ${cursorColumn}, CASE WHEN i.sender_account_id = $1 THEN 'sent' ELSE 'received' END AS role
    FROM ${submittedClaims} JOIN public.posts p ON p.post_id = c.post_id
    WHERE (
      (i.sender_account_id = $1 AND ($2::text IS NULL OR $2 = 'sent')) OR
      (p.author_account_id = $1 AND i.author_readable AND ($2::text IS NULL OR $2 = 'received'))
    ) AND ($3::timestamptz IS NULL OR (c.created_at, c.claim_id) < ($3, $4::text))
    ORDER BY c.created_at DESC, c.claim_id DESC LIMIT $5`, [accountId, role, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ cursorAt, ...row }) => row, row => encode(row.cursorAt, row.claimId));
}

export async function decideClaim(context: DraftContext, postId: string, claimId: string, body: unknown) {
  if (!claimId || claimId.includes('\0')) throw new DraftError(400);
  const { decision } = bodyRecord(body, ['decision']);
  if (decision !== 'approve' && decision !== 'reject') throw new DraftError(400);
  const { client } = context;
  // Use the same post lock as claim submission and verification question edits.
  const post = await foundPost(context, postId, 'author', 'write');
  const { rows: [claim] } = await client.query<{ status: string; has_approval: boolean }>(`
    SELECT i.status, EXISTS (
      SELECT 1 FROM public.post_interactions
      WHERE post_id = $1 AND interaction_kind = 'claim' AND status = 'approved'
    ) AS has_approval FROM ${submittedClaims}
    WHERE c.post_id = $1 AND c.claim_id = $2 AND i.author_readable`, [postId, claimId]);
  if (!claim) throw new DraftError(404);
  if (post.status !== 'open' || claim.status !== 'pending' || claim.has_approval) {
    throw new DraftError(409, undefined, 'CLAIM_DECISION_CONFLICT');
  }

  const approved = decision === 'approve';
  const { rows: [{ at }] } = await client.query<{ at: Date }>('SELECT clock_timestamp()::timestamptz(3) AS at');
  await client.query(`
    WITH decided AS (
      UPDATE public.post_interactions
      SET status = CASE WHEN interaction_id = $2 THEN $3 ELSE 'superseded' END
      WHERE interaction_kind = 'claim' AND post_id = $1 AND status = 'pending'
        AND (interaction_id = $2 OR $4::boolean)
      RETURNING interaction_id, sender_account_id, status
    ), history AS (
      INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      SELECT gen_random_uuid()::text, 'claim', interaction_id, $1, 'claimReviewed', $5 FROM decided
      RETURNING event_id, interaction_id
    ), activity AS (
      INSERT INTO public.activity_notification_outbox (event, resource_id, recipient_account_id, created_at)
      SELECT 'claimDecision', interaction_id, sender_account_id, $5 FROM decided
    )
    INSERT INTO public.push_events (event_id, recipient_id, event_type)
    SELECT history.event_id::uuid, decided.sender_account_id,
      CASE decided.status WHEN 'approved' THEN 'claimApproved' ELSE 'claimDecision' END
    FROM history JOIN decided USING (interaction_id)
    ON CONFLICT DO NOTHING`,
  [postId, claimId, approved ? 'approved' : 'rejected', approved, at]);

  if (approved) {
    await client.query(`INSERT INTO public.claim_conversations (conversation_id, claim_id, post_id, updated_at)
      VALUES ($1, $2, $3, $4)`, [randomUUID(), claimId, postId, at]);
  }
  return readVerificationClaim(context, postId, claimId);
}
