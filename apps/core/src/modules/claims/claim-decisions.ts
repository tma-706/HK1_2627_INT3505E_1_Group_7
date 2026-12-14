import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../pagination.js';
import type { SessionContext } from '../session-context.js';
import { OperationError } from '../operation-error.js';
import { bodyRecord } from '../request-body.js';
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
const cursorColumn = `to_char(i.submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"`;

export async function listPostClaims(context: SessionContext, postId: string, query: ClaimQuery, secret: string) {
  await foundPost(context, postId, 'author', 'share');
  const position = pagePosition(query, secret, ['listPostClaims', context.accountId, postId, 'createdAt:claimId:desc']);
  if (!position) throw new OperationError(400);
  const { limit, after, encode } = position;
  const { rows } = await context.client.query<ClaimSummary>(`
    SELECT ${claimColumns}, ${cursorColumn} FROM ${submittedClaims}
    WHERE i.post_id = $1 AND i.author_readable
      AND ($2::timestamptz IS NULL OR (i.submitted_at, i.claim_id) < ($2, $3::text))
    ORDER BY i.submitted_at DESC, i.claim_id DESC LIMIT $4`, [postId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ cursorAt, ...row }) => row, row => encode(row.cursorAt, row.claimId));
}

export async function listMyClaims({ client, accountId }: SessionContext, query: ClaimQuery, secret: string) {
  const { role } = query;
  if (role !== undefined && role !== 'sent' && role !== 'received') throw new OperationError(400);
  const position = pagePosition(query, secret, ['listMyClaims', accountId, role ?? null, 'createdAt:claimId:desc']);
  if (!position) throw new OperationError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<ClaimSummary & { role: 'sent' | 'received' }>(`
    SELECT ${claimColumns}, ${cursorColumn}, CASE WHEN i.sender_account_id = $1 THEN 'sent' ELSE 'received' END AS role
    FROM ${submittedClaims} JOIN public.posts p ON p.post_id = i.post_id
    WHERE (
      (i.sender_account_id = $1 AND ($2::text IS NULL OR $2 = 'sent')) OR
      (p.author_account_id = $1 AND i.author_readable AND ($2::text IS NULL OR $2 = 'received'))
    ) AND ($3::timestamptz IS NULL OR (i.submitted_at, i.claim_id) < ($3, $4::text))
    ORDER BY i.submitted_at DESC, i.claim_id DESC LIMIT $5`, [accountId, role, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, ({ cursorAt, ...row }) => row, row => encode(row.cursorAt, row.claimId));
}

export async function decideClaim(context: SessionContext, postId: string, claimId: string, body: unknown) {
  if (!claimId || claimId.includes('\0')) throw new OperationError(400);
  const { decision } = bodyRecord(body, ['decision']);
  if (decision !== 'approve' && decision !== 'reject') throw new OperationError(400);
  const { client } = context;
  // Use the same post lock as claim submission and verification question edits.
  const post = await foundPost(context, postId, 'author', 'write');
  const { rows: [claim] } = await client.query<{ status: string; has_approval: boolean }>(`
    SELECT i.status, EXISTS (
      SELECT 1 FROM public.post_interactions
      WHERE post_id = $1 AND interaction_kind = 'claim' AND status = 'approved'
    ) AS has_approval FROM ${submittedClaims}
    WHERE i.post_id = $1 AND i.claim_id = $2 AND i.author_readable`, [postId, claimId]);
  if (!claim) throw new OperationError(404);
  if (post.status !== 'open' || claim.status !== 'pending' || claim.has_approval) {
    throw new OperationError(409, undefined, 'CLAIM_DECISION_CONFLICT');
  }

  const approved = decision === 'approve';
  const { rows: [{ at }] } = await client.query<{ at: Date }>('SELECT clock_timestamp()::timestamptz(3) AS at');
  await client.query(`
    WITH decided AS (
      UPDATE public.post_interactions
      SET status = CASE WHEN interaction_id = $2 THEN $3 ELSE 'superseded' END
      WHERE interaction_kind = 'claim' AND post_id = $1 AND status = 'pending'
        AND (interaction_id = $2 OR $4::boolean)
      RETURNING interaction_id, sender_account_id, submitted_at
    ), history AS (
      INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      SELECT gen_random_uuid()::text, 'claim', interaction_id, $1, 'claimReviewed', $5 FROM decided
    )
    INSERT INTO public.notifications (notification_id, event, post_id, claim_id, recipient_account_id, created_at)
    SELECT gen_random_uuid()::text, 'claimDecision', $1, interaction_id, sender_account_id, $5 FROM decided WHERE submitted_at IS NOT NULL`,
  [postId, claimId, approved ? 'approved' : 'rejected', approved, at]);

  if (approved) {
    await client.query(`INSERT INTO public.claim_conversations (conversation_id, claim_id, post_id, updated_at)
      VALUES ($1, $2, $3, $4)`, [randomUUID(), claimId, postId, at]);
  }
  return readVerificationClaim(context, postId, claimId);
}
