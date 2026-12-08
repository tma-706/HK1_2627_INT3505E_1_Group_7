import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from './draft-http.js';
import { bodyRecord, DraftError, requiredText } from './draft-policy.js';

type ReturnRow = {
  request_id: string; post_id: string; interaction_id: string; interaction_kind: 'claim' | 'response';
  initiator_id: string; counterpart_id: string; started_at: Date; deadline_at: Date;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'legacyUnresolved';
  initiator_confirmed_at: Date | null; counterpart_confirmed_at: Date | null;
  finished_at: Date | null; cancelled_by: string | null;
  author_account_id: string; conversation_id: string | null;
};

function summary(row: ReturnRow) {
  return {
    requestId: row.request_id, postId: row.post_id, interactionId: row.interaction_id,
    status: row.status, startedAt: row.started_at, confirmationDueAt: row.deadline_at,
    finishedAt: row.finished_at,
  };
}

const returnSource = `public.post_returns r JOIN public.posts p USING (post_id)
  LEFT JOIN public.claim_conversations c ON c.post_id = r.post_id
    AND ((r.interaction_kind = 'claim' AND c.claim_id = r.interaction_id)
      OR (r.interaction_kind = 'response' AND c.response_id = r.interaction_id))`;

function role(row: ReturnRow, accountId: string) {
  return (row.interaction_kind === 'claim') === (accountId === row.author_account_id) ? 'finder' : 'owner';
}

async function participantView(context: DraftContext, row: ReturnRow) {
  const first = row.initiator_id === context.accountId;
  const myConfirmed = Boolean(first ? row.initiator_confirmed_at : row.counterpart_confirmed_at);
  const otherConfirmed = Boolean(first ? row.counterpart_confirmed_at : row.initiator_confirmed_at);
  const expired = row.status === 'pending' && +(await now(context)) >= +row.deadline_at;
  const active = row.status === 'pending' && !expired;
  const { rows: [receipt] } = await context.client.query(`
    SELECT report_id AS "reportId", created_at AS "createdAt" FROM public.return_dispute_reports
    WHERE request_id = $1 AND reporter_id = $2`, [row.request_id, context.accountId]);
  return {
    ...summary(row), status: expired ? 'expired' : row.status, finishedAt: expired ? row.deadline_at : row.finished_at,
    conversationId: row.conversation_id, viewerRole: role(row, context.accountId), myConfirmed, otherConfirmed,
    cancelledBy: row.cancelled_by ? role(row, row.cancelled_by) : null,
    myDisputeReceipt: receipt ?? null, canConfirm: active && !myConfirmed, canCancel: active,
  };
}

async function requestRow({ client, accountId }: DraftContext, postId: string, requestId: string) {
  if (postId.includes('\0') || requestId.includes('\0')) throw new DraftError(400);
  const { rows: [row] } = await client.query<ReturnRow>(`
    SELECT r.*, p.author_account_id, c.conversation_id FROM ${returnSource}
    WHERE r.post_id = $1 AND r.request_id = $2 AND $3 IN (r.initiator_id, r.counterpart_id)`,
  [postId, requestId, accountId]);
  if (!row) throw new DraftError(404);
  return row;
}

export async function getReturnRequest(context: DraftContext, postId: string, requestId: string) {
  return participantView(context, await requestRow(context, postId, requestId));
}

async function lockPost({ client }: DraftContext, postId: string) {
  if (postId.includes('\0')) throw new DraftError(400);
  const { rows: [post] } = await client.query<{ author_account_id: string | null; status: string }>(`
    SELECT author_account_id, status FROM public.posts WHERE post_id = $1 FOR UPDATE`, [postId]);
  if (!post) throw new DraftError(404);
  return post;
}

async function now(context: DraftContext): Promise<Date> {
  const { rows: [row] } = await context.client.query<{ at: Date }>("SELECT date_trunc('milliseconds', clock_timestamp()) AS at");
  return row.at;
}

async function updatePost({ client }: DraftContext, postId: string, status: string, at: Date) {
  const { rows: [row] } = await client.query(`
    UPDATE public.posts SET status = $2, lifecycle_changed_at = $3 WHERE post_id = $1
    RETURNING post_id AS "postId", status, visibility, lifecycle_changed_at AS "updatedAt"`, [postId, status, at]);
  return row;
}

export async function beginReturn({ client }: DraftContext, postId: string, kind: 'claim' | 'response',
  interactionId: string, conversationId: string, at: Date) {
  const requestId = randomUUID();
  await client.query(`
    INSERT INTO public.post_returns
      (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, status)
    SELECT $1, i.post_id, i.interaction_kind, i.interaction_id, p.author_account_id, i.sender_account_id, $5, 'pending'
    FROM public.post_interactions i JOIN public.posts p USING (post_id)
    WHERE (i.post_id, i.interaction_kind, i.interaction_id) = ($2, $3, $4)`,
  [requestId, postId, kind, interactionId, at]);
  await client.query(`
    WITH held AS (
      UPDATE public.post_interactions SET held_by_return = $1 WHERE post_id = $2 AND status = 'pending'
      RETURNING *
    ), history AS (
      INSERT INTO public.post_interaction_events
      SELECT gen_random_uuid()::text, interaction_kind, interaction_id, post_id, 'returnUpdated', $3 FROM held
    )
    INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
    SELECT 'itemHeld', post_id, interaction_id, CASE interaction_kind WHEN 'claim' THEN 'claim' ELSE 'finderResponse' END,
      sender_account_id, $3::timestamptz, $1 FROM held
    UNION ALL
    SELECT 'returnSelected', post_id, $4, 'conversation', counterpart_id, $3, $1
    FROM public.post_returns WHERE request_id = $1`, [requestId, postId, at, conversationId]);
}

export async function returnActions(client: DraftContext['client'], postId: string, accountId: string) {
  const { rows: [row] } = await client.query(`
    SELECT p.author_account_id = $2 AS "isAuthor",
      p.status = 'open' AND p.author_account_id = $2 AND r.request_id IS NULL AS "canClose",
      false AS "canStartReturn",
      COALESCE(p.author_account_id = $2 AND p.status = 'closed' AND p.visibility NOT IN ('hidden', 'removed')
        AND clock_timestamp() < p.lifecycle_changed_at + interval '168 hours'
        AND NOT EXISTS (SELECT FROM public.claim_conversations WHERE post_id = p.post_id)
        AND NOT EXISTS (SELECT FROM public.post_interactions WHERE post_id = p.post_id
          AND (status IN ('approved', 'accepted') OR end_reason = 'legacyUnresolved')), false) AS "canReopen",
      r.request_id AS "activeReturnRequestId", c.conversation_id AS "activeConversationId"
    FROM public.posts p
    LEFT JOIN public.post_returns r ON r.post_id = p.post_id AND r.status = 'pending'
    LEFT JOIN public.claim_conversations c ON c.post_id = p.post_id
      AND ((r.interaction_kind = 'claim' AND c.claim_id = r.interaction_id)
        OR (r.interaction_kind = 'response' AND c.response_id = r.interaction_id))
      AND $2 IN (r.initiator_id, r.counterpart_id)
    WHERE p.post_id = $1 AND (p.author_account_id = $2 OR c.conversation_id IS NOT NULL)`, [postId, accountId]);
  return row;
}

export async function closePost(context: DraftContext, postId: string, input: unknown) {
  const { reason } = bodyRecord(input, ['reason']);
  if (!['returnedViaApp', 'resolvedElsewhere', 'postedByMistake', 'noLongerNeeded'].some(value => value === reason)) {
    throw new DraftError(400);
  }
  const post = await lockPost(context, postId);
  const { client, accountId } = context;
  if (reason === 'returnedViaApp') {
    const actions = await returnActions(client, postId, accountId);
    if (!actions) throw new DraftError(404);
    throw new DraftError(409);
  }
  if (post.author_account_id !== accountId) throw new DraftError(404);
  const actions = await returnActions(client, postId, accountId);
  if (!actions.canClose) throw new DraftError(409);
  const at = await now(context);
  await client.query(`
    WITH ended AS (
      UPDATE public.post_interactions SET status = 'superseded', end_reason = 'closed'
      WHERE post_id = $1 AND status = 'pending' RETURNING *
    ), history AS (
      INSERT INTO public.post_interaction_events
      SELECT gen_random_uuid()::text, interaction_kind, interaction_id, post_id, 'returnUpdated', $2 FROM ended
    )
    INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
    SELECT 'itemClosed', post_id, interaction_id, CASE interaction_kind WHEN 'claim' THEN 'claim' ELSE 'finderResponse' END,
      sender_account_id, $2, $3 FROM ended`, [postId, at, randomUUID()]);
  return updatePost(context, postId, 'closed', at);
}

export async function reopenPost(context: DraftContext, postId: string) {
  const post = await lockPost(context, postId);
  if (post.author_account_id !== context.accountId) throw new DraftError(404);
  const actions = await returnActions(context.client, postId, context.accountId);
  if (!actions.canReopen) throw new DraftError(409);
  return { ...await updatePost(context, postId, 'open', await now(context)), activeReturnRequestId: null, canReopen: false };
}

export async function changeReturn(context: DraftContext, postId: string, requestId: string,
  action: 'invite' | 'complete' | 'cancel') {
  await requestRow(context, postId, requestId);
  const post = await lockPost(context, postId);
  const row = await requestRow(context, postId, requestId);
  const at = await now(context);
  const { client, accountId } = context;
  const first = row.initiator_id === accountId;
  const alreadyConfirmed = first ? row.initiator_confirmed_at : row.counterpart_confirmed_at;
  const otherConfirmed = first ? row.counterpart_confirmed_at : row.initiator_confirmed_at;
  if (+at >= +context.expiresAt) throw new DraftError(401);
  const conflict = new DraftError(409, undefined, 'RETURN_CONFIRMATION_CONFLICT');
  if (row.status === 'pending' && +at >= +row.deadline_at) {
    await client.query("SELECT public.finish_post_return($1, 'expired', $2, NULL)", [requestId, row.deadline_at]);
    return null;
  }
  if (action === 'cancel' ? row.cancelled_by === accountId : alreadyConfirmed && ['pending', 'confirmed'].includes(row.status)) {
    return participantView(context, row);
  }
  if (row.status !== 'pending' || post.status !== 'open') throw conflict;
  if (action !== 'cancel' && (action === 'complete') !== Boolean(otherConfirmed)) throw conflict;
  if (action !== 'cancel') {
    await client.query(`UPDATE public.post_returns SET ${first ? 'initiator' : 'counterpart'}_confirmed_at = $2
      WHERE request_id = $1`, [requestId, at]);
  }
  if (action === 'complete' || action === 'cancel') {
    await client.query('SELECT public.finish_post_return($1, $2, $3, $4)',
      [requestId, action === 'complete' ? 'confirmed' : 'cancelled', at, accountId]);
  } else {
    await client.query(`
      INSERT INTO public.return_activity (event, post_id, resource_id, target, recipient_id, created_at, dedupe_key)
      VALUES ('returnInvitation', $1, $2, 'conversation', $3, $4, $5)`,
    [postId, row.conversation_id, first ? row.counterpart_id : row.initiator_id, at, requestId]);
  }
  await client.query('UPDATE public.claim_conversations SET updated_at = GREATEST(updated_at, $2) WHERE conversation_id = $1',
    [row.conversation_id, at]);
  return getReturnRequest(context, postId, requestId);
}

export async function reportReturn(context: DraftContext, postId: string, input: unknown) {
  const { reason, returnRequestId, note } = bodyRecord(input, ['reason', 'returnRequestId', 'note']);
  if (reason !== 'other') throw new DraftError(400);
  const requestId = requiredText(returnRequestId, 'returnRequestId', 1, 200);
  const comment = note === undefined ? null : requiredText(note, 'note', 1, 4000);
  await requestRow(context, postId, requestId);
  const { rows: [receipt] } = await context.client.query<{ reportId: string; createdAt: Date }>(`
    INSERT INTO public.return_dispute_reports (report_id, request_id, reporter_id, note, created_at)
    VALUES ($1, $2, $3, $4, clock_timestamp()) ON CONFLICT (request_id, reporter_id) DO NOTHING
    RETURNING report_id AS "reportId", created_at AS "createdAt"`, [randomUUID(), requestId, context.accountId, comment]);
  if (!receipt) throw new DraftError(409, undefined, 'POST_ALREADY_REPORTED');
  return receipt;
}

export async function listReturnReviews(context: DraftContext, query: { cursor?: unknown; limit?: unknown }, secret: string) {
  const { client, accountId } = context;
  const permission = await client.query(`SELECT 1 FROM public.return_review_readers
    JOIN public.identity_accounts USING (account_id) WHERE account_id = $1 AND role = 'admin'`, [accountId]);
  if (!permission.rowCount) throw new DraftError(403);
  const position = pagePosition(query, secret, ['listPendingReturnReviews', accountId]);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<ReturnRow & { queued_at: Date }>(`
    SELECT * FROM (
      SELECT r.*, min(d.created_at) AS queued_at
      FROM public.post_returns r JOIN public.return_dispute_reports d USING (request_id)
      GROUP BY r.request_id
    ) queue WHERE queued_at IS NOT NULL AND ($1::timestamptz IS NULL OR (queued_at, request_id) > ($1, $2::text))
    ORDER BY queued_at, request_id LIMIT $3`, [after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, summary, row => encode(row.queued_at, row.request_id));
}
