import { randomUUID } from 'node:crypto';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { bodyRecord } from '../../shared/input.js';

const hour = 3_600_000;
const week = 168 * hour;
export const startableReturn = "p.status = 'open' AND p.visibility NOT IN ('hidden', 'removed')";
const accepted = "status IN ('approved', 'accepted')";

type ReturnPost = { type: 'found' | 'lost'; author_account_id: string | null };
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

function participantView(context: SessionContext, row: ReturnRow & ReturnPost & { at: Date }) {
  const { at } = row;
  const isInitiator = row.initiator_id === context.accountId;
  const confirmationExpired = +at >= +row.started_at + 72 * hour;
  const isFinder = (row.type === 'found') === (row.author_account_id === context.accountId);
  return {
    ...summary(row), viewerRole: isInitiator ? 'initiator' : 'counterpart',
    viewerItemRole: isFinder ? 'finder' : 'owner',
    myCancellationConsent: isInitiator ? row.initiator_consent : row.counterpart_consent,
    otherCancellationConsent: isInitiator ? row.counterpart_consent : row.initiator_consent,
    canConfirm: !isInitiator && row.status === 'pending' && !confirmationExpired,
    confirmationExpired,
    needsReview: row.status === 'pending' && +at >= +row.started_at + week,
  };
}

async function requestRow({ client, accountId }: SessionContext, postId: string, requestId: string) {
  const { rows: [row] } = await client.query<ReturnRow & ReturnPost & { at: Date }>(`
    SELECT r.*, p.type, p.author_account_id, clock_timestamp() AS at
    FROM public.post_returns r JOIN public.posts p USING (post_id)
    WHERE r.post_id = $1 AND r.request_id = $2 AND $3 IN (r.initiator_id, r.counterpart_id)`,
  [postId, requestId, accountId]);
  if (!row) throw new OperationError(404);
  return row;
}

export async function getReturnRequest(context: SessionContext, postId: string, requestId: string) {
  const row = await requestRow(context, postId, requestId);
  return participantView(context, row);
}

async function lockPost({ client, accountId }: SessionContext, postId: string, requestId?: string) {
  const { rows: [post] } = await client.query<ReturnPost & {
    status: string; visibility: string; lifecycle_changed_at: Date | null; startable: boolean;
  }>(`
    SELECT type, author_account_id, status, visibility, lifecycle_changed_at, ${startableReturn} AS startable
    FROM public.posts p WHERE p.post_id = $1
      AND ($2::text IS NULL OR EXISTS (SELECT FROM public.post_returns r
        WHERE r.post_id = p.post_id AND r.request_id = $2 AND $3 IN (r.initiator_id, r.counterpart_id)))
    FOR UPDATE OF p`, [postId, requestId ?? null, accountId]);
  if (!post) throw new OperationError(404);
  return post;
}

async function now(context: SessionContext): Promise<Date> {
  const { rows: [row] } = await context.client.query<{ at: Date }>('SELECT clock_timestamp() AS at');
  return row.at;
}

async function updatePost({ client }: SessionContext, postId: string, status: string, at: Date) {
  const { rows: [row] } = await client.query(`
    UPDATE public.posts SET status = $2, lifecycle_changed_at = $3 WHERE post_id = $1
    RETURNING post_id AS "postId", status, visibility, lifecycle_changed_at AS "updatedAt"`, [postId, status, at]);
  return row;
}

export async function returnActions(client: SessionContext['client'], postId: string, accountId: string) {
  const { rows: [row] } = await client.query(`
    SELECT p.author_account_id = $2 AS "isAuthor",
      p.status = 'open' AND p.author_account_id = $2 AS "canClose",
      false AS "canStartReturn",
      COALESCE(p.author_account_id = $2 AND p.status = 'closed' AND p.visibility NOT IN ('hidden', 'removed')
        AND clock_timestamp() < p.lifecycle_changed_at + interval '168 hours'
        AND NOT EXISTS (SELECT FROM public.post_interactions WHERE post_id = p.post_id AND ${accepted}), false) AS "canReopen",
      (SELECT request_id FROM public.post_returns WHERE post_id = p.post_id AND status = 'pending'
        AND $2 IN (initiator_id, counterpart_id)) AS "activeReturnRequestId"
    FROM public.posts p WHERE p.post_id = $1`, [postId, accountId]);
  return row;
}

export async function closePost(context: SessionContext, postId: string, input: unknown) {
  const { reason } = bodyRecord(input, ['reason']);
  if (reason !== 'returnedViaApp' && reason !== 'resolvedElsewhere' &&
      reason !== 'postedByMistake' && reason !== 'noLongerNeeded') throw new OperationError(400);
  const post = await lockPost(context, postId);
  const { accountId } = context;
  if (post.author_account_id !== accountId) throw new OperationError(404);
  if (post.status !== 'open' || reason === 'returnedViaApp') throw new OperationError(409);
  return updatePost(context, postId, 'closed', await now(context));
}

export async function startConversationReturn(context: SessionContext, postId: string, interaction: {
  kind: 'claim' | 'response'; id: string; owner: string;
}) {
  // Caller holds the post lock and has rechecked the roles and ownership confirmation.
  const { client, accountId } = context;
  const at = await now(context);
  await client.query(`
    WITH competing AS (
      UPDATE public.post_interactions
      SET status = CASE WHEN status = 'pending' THEN 'superseded' ELSE 'withdrawn' END
      WHERE post_id = $1 AND (interaction_kind, interaction_id) <> ($2, $3)
        AND status IN ('pending', 'approved', 'accepted')
      RETURNING interaction_kind, interaction_id, post_id, status
    ), archived AS (
      UPDATE public.claim_conversations c SET match_cancelled_at = $4
      FROM competing i WHERE i.status = 'withdrawn' AND c.post_id = i.post_id
        AND (CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'response' END, COALESCE(c.claim_id, c.response_id))
          = (i.interaction_kind, i.interaction_id)
    )
    INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
    SELECT gen_random_uuid()::text, interaction_kind, interaction_id, post_id,
      CASE WHEN interaction_kind = 'claim' THEN 'claimReviewed' ELSE 'responseReviewed' END, $4 FROM competing`,
  [postId, interaction.kind, interaction.id, at]);
  await client.query(`
    INSERT INTO public.post_returns
      (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
  [randomUUID(), postId, interaction.kind, interaction.id, accountId, interaction.owner, at]);
  await updatePost(context, postId, 'pendingReturnConfirmation', at);
}

export async function reopenPost(context: SessionContext, postId: string) {
  const post = await lockPost(context, postId);
  if (post.author_account_id !== context.accountId) throw new OperationError(404);
  const actions = await returnActions(context.client, postId, context.accountId);
  if (!actions.canReopen) throw new OperationError(409);
  return { ...await updatePost(context, postId, 'open', await now(context)), activeReturnRequestId: null, canReopen: false };
}

export async function changeReturn(context: SessionContext, postId: string, requestId: string, consent?: boolean) {
  const post = await lockPost(context, postId, requestId);
  const row = await requestRow(context, postId, requestId);
  const { at } = row;
  const confirmation = consent === undefined;
  const conflict = new OperationError(409, undefined, confirmation ? 'RETURN_CONFIRMATION_CONFLICT' : undefined);
  if (confirmation && row.status === 'confirmed' && row.counterpart_id === context.accountId && post.status === 'returned') {
    return { postId, status: post.status, visibility: post.visibility, updatedAt: post.lifecycle_changed_at,
      activeReturnRequestId: null, canReopen: false };
  }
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
  if (cancel) await client.query(`
    UPDATE public.claim_conversations SET ownership_confirmed_at = NULL
    WHERE post_id = $1 AND COALESCE(claim_id, response_id) = $2 AND ownership_confirmed_at IS NOT NULL`,
  [postId, row.interaction_id]);
  return { ...await updatePost(context, postId, confirmation ? 'returned' : 'open', at), activeReturnRequestId: null, canReopen: false };
}
