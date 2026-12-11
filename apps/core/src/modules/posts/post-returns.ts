import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from './draft-http.js';
import { bodyRecord, DraftError, requiredText } from './draft-policy.js';

const hour = 3_600_000;
const week = 168 * hour;
const accepted = "status IN ('approved', 'accepted')";

type ReturnRow = {
  request_id: string; post_id: string; interaction_id: string;
  initiator_id: string; counterpart_id: string; started_at: Date;
  status: 'pending' | 'confirmed' | 'cancelled';
  initiator_consent: boolean | null; counterpart_consent: boolean | null;
};

function summary(row: ReturnRow) {
  return {
    requestId: row.request_id, postId: row.post_id, interactionId: row.interaction_id,
    status: row.status, startedAt: row.started_at, confirmationDueAt: new Date(+row.started_at + 72 * hour),
    needsReviewAt: new Date(+row.started_at + week), counterpartConfirmed: row.status === 'confirmed',
  };
}

async function participantView(context: DraftContext, row: ReturnRow) {
  const isInitiator = row.initiator_id === context.accountId;
  const at = +(await now(context));
  const confirmationExpired = at >= +row.started_at + 72 * hour;
  const { rows: [post] } = await context.client.query<{
    type: 'found' | 'lost'; author_account_id: string | null; report_id: string | null; created_at: Date | null;
  }>(`
    SELECT p.type, p.author_account_id, d.report_id, d.created_at
    FROM public.posts p LEFT JOIN public.return_dispute_reports d ON d.request_id = $1 AND d.reporter_id = $2
    WHERE p.post_id = $3`, [row.request_id, context.accountId, row.post_id]);
  const isFinder = (post.type === 'found') === (post.author_account_id === context.accountId);
  return {
    ...summary(row), viewerRole: isInitiator ? 'initiator' : 'counterpart',
    viewerItemRole: isFinder ? 'finder' : 'owner',
    myCancellationConsent: isInitiator ? row.initiator_consent : row.counterpart_consent,
    otherCancellationConsent: isInitiator ? row.counterpart_consent : row.initiator_consent,
    myDisputeReceipt: post.report_id ? { reportId: post.report_id, createdAt: post.created_at } : null,
    canConfirm: !isInitiator && row.status === 'pending' && !confirmationExpired,
    confirmationExpired,
    needsReview: row.status === 'pending' && at >= +row.started_at + week,
  };
}

async function requestRow({ client, accountId }: DraftContext, postId: string, requestId: string) {
  const { rows: [row] } = await client.query<ReturnRow>(`
    SELECT * FROM public.post_returns
    WHERE post_id = $1 AND request_id = $2 AND $3 IN (initiator_id, counterpart_id)`,
  [postId, requestId, accountId]);
  if (!row) throw new DraftError(404);
  return row;
}

export async function getReturnRequest(context: DraftContext, postId: string, requestId: string) {
  return participantView(context, await requestRow(context, postId, requestId));
}

async function lockPost({ client }: DraftContext, postId: string) {
  const { rows: [post] } = await client.query<{
    author_account_id: string | null; status: string; visibility: string; lifecycle_changed_at: Date | null;
  }>(`
    SELECT author_account_id, status, visibility, lifecycle_changed_at
    FROM public.posts WHERE post_id = $1 FOR UPDATE`, [postId]);
  if (!post) throw new DraftError(404);
  return post;
}

async function now(context: DraftContext): Promise<Date> {
  const { rows: [row] } = await context.client.query<{ at: Date }>('SELECT clock_timestamp() AS at');
  return row.at;
}

async function updatePost({ client }: DraftContext, postId: string, status: string, at: Date) {
  const { rows: [row] } = await client.query(`
    UPDATE public.posts SET status = $2, lifecycle_changed_at = $3 WHERE post_id = $1
    RETURNING post_id AS "postId", status, visibility, lifecycle_changed_at AS "updatedAt"`, [postId, status, at]);
  return row;
}

export async function returnActions(client: DraftContext['client'], postId: string, accountId: string) {
  const { rows: [row] } = await client.query(`
    SELECT p.author_account_id = $2 AS "isAuthor",
      p.status = 'open' AND p.author_account_id = $2 AS "canClose",
      p.status = 'open' AND EXISTS (SELECT FROM public.post_interactions i WHERE i.post_id = p.post_id
        AND ${accepted} AND $2 IN (p.author_account_id, i.sender_account_id)) AS "canStartReturn",
      COALESCE(p.author_account_id = $2 AND p.status = 'closed' AND p.visibility NOT IN ('hidden', 'removed')
        AND clock_timestamp() < p.lifecycle_changed_at + interval '168 hours'
        AND NOT EXISTS (SELECT FROM public.post_interactions WHERE post_id = p.post_id AND ${accepted}), false) AS "canReopen",
      (SELECT request_id FROM public.post_returns WHERE post_id = p.post_id AND status = 'pending'
        AND $2 IN (initiator_id, counterpart_id)) AS "activeReturnRequestId"
    FROM public.posts p WHERE p.post_id = $1`, [postId, accountId]);
  return row;
}

export async function closePost(context: DraftContext, postId: string, input: unknown) {
  const { reason } = bodyRecord(input, ['reason']);
  if (reason !== 'returnedViaApp' && reason !== 'resolvedElsewhere' &&
      reason !== 'postedByMistake' && reason !== 'noLongerNeeded') throw new DraftError(400);
  const post = await lockPost(context, postId);
  const { client, accountId } = context;
  const at = await now(context);
  if (reason !== 'returnedViaApp') {
    if (post.author_account_id !== accountId) throw new DraftError(404);
    if (post.status !== 'open') throw new DraftError(409);
    return updatePost(context, postId, 'closed', at);
  }
  const { rows: [interaction] } = await client.query(`
    SELECT interaction_kind, interaction_id, sender_account_id,
      EXISTS (SELECT 1 FROM public.claim_conversations c WHERE c.post_id = $1
        AND c.match_cancelled_at IS NULL AND c.handover_first_agreed_by IS NOT NULL) AS handover_started
    FROM public.post_interactions
    WHERE post_id = $1 AND ${accepted}`, [postId]);
  if (post.author_account_id !== accountId && interaction?.sender_account_id !== accountId) throw new DraftError(404);
  if (!post.author_account_id || !interaction || interaction.handover_started || post.status !== 'open') throw new DraftError(409);
  const counterpart = accountId === post.author_account_id ? interaction.sender_account_id : post.author_account_id;
  if (counterpart === accountId) throw new DraftError(409);
  const { rows: [row] } = await client.query<ReturnRow>(`
    INSERT INTO public.post_returns
      (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING *`,
  [randomUUID(), postId, interaction.interaction_kind, interaction.interaction_id, accountId, counterpart, at]);
  return { ...await updatePost(context, postId, 'pendingReturnConfirmation', at), returnRequest: await participantView(context, row) };
}

export async function reopenPost(context: DraftContext, postId: string) {
  const post = await lockPost(context, postId);
  if (post.author_account_id !== context.accountId) throw new DraftError(404);
  const actions = await returnActions(context.client, postId, context.accountId);
  if (!actions.canReopen) throw new DraftError(409);
  return { ...await updatePost(context, postId, 'open', await now(context)), activeReturnRequestId: null, canReopen: false };
}

export async function changeReturn(context: DraftContext, postId: string, requestId: string, consent?: boolean) {
  await requestRow(context, postId, requestId);
  const post = await lockPost(context, postId);
  const row = await requestRow(context, postId, requestId);
  const at = await now(context);
  const confirmation = consent === undefined;
  const conflict = new DraftError(409, undefined, confirmation ? 'RETURN_CONFIRMATION_CONFLICT' : undefined);
  if (post.status !== 'pendingReturnConfirmation' || row.status !== 'pending') throw conflict;
  const { client, accountId } = context;
  if (confirmation && (row.counterpart_id !== accountId || +at >= +row.started_at + 72 * hour)) throw conflict;
  const initiator = row.initiator_id === accountId;
  const cancel = consent === true && (initiator ? row.counterpart_consent : row.initiator_consent) === true;
  await client.query(`
    UPDATE public.post_returns SET initiator_consent = $2, counterpart_consent = $3, status = $4, finished_at = $5
    WHERE request_id = $1`, [requestId, !confirmation && initiator ? consent : row.initiator_consent,
    !confirmation && !initiator ? consent : row.counterpart_consent,
    confirmation ? 'confirmed' : cancel ? 'cancelled' : 'pending', confirmation || cancel ? at : null]);
  if (!confirmation && !cancel) return { postId, status: post.status, visibility: post.visibility,
    updatedAt: at, activeReturnRequestId: requestId, canReopen: false };
  return { ...await updatePost(context, postId, confirmation ? 'returned' : 'open', at), activeReturnRequestId: null, canReopen: false };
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
      SELECT r.*, LEAST(min(d.created_at), CASE WHEN r.status = 'pending'
        AND r.started_at + interval '168 hours' <= clock_timestamp() THEN r.started_at + interval '168 hours' END) AS queued_at
      FROM public.post_returns r LEFT JOIN public.return_dispute_reports d USING (request_id)
      GROUP BY r.request_id
    ) queue WHERE queued_at IS NOT NULL AND ($1::timestamptz IS NULL OR (queued_at, request_id) > ($1, $2::text))
    ORDER BY queued_at, request_id LIMIT $3`, [after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, summary, row => encode(row.queued_at, row.request_id));
}
