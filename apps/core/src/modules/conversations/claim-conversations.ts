import { changeReturn, startConversationReturn, startableReturn } from '../posts/post-returns.js';
import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../../shared/pagination.js';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { bodyRecord, requiredText } from '../../shared/input.js';

type ChatQuery = { preview?: unknown; cursor?: unknown; limit?: unknown };
type Conversation = {
  conversationId: string;
  postId: string;
  interactionId: string;
  interactionType: 'claim' | 'finderResponse';
  mode: 'readOnly' | 'readWrite';
  updatedAt: Date;
  canCancelMatch: boolean;
  handoverCompleted?: boolean;
  canAgreeHandover?: boolean;
  myHandoverAgreement?: boolean;
  awaitingMyHandoverAgreement?: boolean;
  handoverStage?: 'identify' | 'awaitOwner' | 'awaitFinder' | 'agreeToReturn' | 'awaitReceipt' | 'confirmReceipt' | 'receiptExpired';
  postTitle?: string | null;
  readOnlyReason?: 'matchCancelled' | null;
};
type Message = { messageId: string; conversationId: string; senderId: string; text: string; sentAt: Date };

const updatedAt = 'COALESCE(c.match_cancelled_at, GREATEST(c.updated_at, p.lifecycle_changed_at, p.chat_read_only_since))';
const canConfirm = "(r.counterpart_id = $1 AND r.started_at > statement_timestamp() - interval '72 hours')";
const viewerIsFinder = "((p.type = 'found') = (p.author_account_id = $1))";
const handoverStage = `CASE
  WHEN c.match_cancelled_at IS NOT NULL THEN NULL
  WHEN ${startableReturn} THEN CASE
    WHEN c.ownership_confirmed_at IS NULL THEN CASE WHEN ${viewerIsFinder} THEN 'awaitOwner' ELSE 'identify' END
    WHEN ${viewerIsFinder} THEN 'agreeToReturn' ELSE 'awaitFinder' END
  WHEN r.request_id IS NOT NULL AND c.ownership_confirmed_at IS NOT NULL THEN CASE
    WHEN r.started_at <= statement_timestamp() - interval '72 hours' THEN 'receiptExpired'
    WHEN ${viewerIsFinder} THEN 'awaitReceipt' ELSE 'confirmReceipt' END
  END`;
const canVote = `(c.match_cancelled_at IS NULL AND ((${startableReturn}) OR ${canConfirm}))`;
const completed = "(c.match_cancelled_at IS NULL AND p.status = 'returned' AND i.status IN ('approved','accepted'))";
// Only historical chat completions keep the original writable conversation.
const legacyWritable = "(c.handover_completed_at IS NOT NULL AND p.status = 'returned')";
const historyExpired = `(NOT ${legacyWritable} AND COALESCE(
  COALESCE(c.match_cancelled_at, p.chat_read_only_since) + interval '12 months' <= statement_timestamp(), false))`;
const conversationColumns = `c.conversation_id AS "conversationId", c.post_id AS "postId",
  COALESCE(c.claim_id, c.response_id) AS "interactionId",
  CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'finderResponse' END AS "interactionType",
  CASE WHEN c.match_cancelled_at IS NOT NULL OR (p.status IN ('closed', 'returned') AND NOT ${legacyWritable})
    THEN 'readOnly' ELSE 'readWrite' END AS mode,
  (c.match_cancelled_at IS NULL AND (p.status = 'open' OR
    (r.request_id IS NOT NULL AND c.ownership_confirmed_at IS NULL))) AS "canCancelMatch",
  CASE WHEN c.match_cancelled_at IS NOT NULL THEN 'matchCancelled' END AS "readOnlyReason",
  ${completed} AS "handoverCompleted",
  ${canVote} AS "canAgreeHandover",
  (${completed} OR r.initiator_id = $1) AS "myHandoverAgreement",
  (${canVote} AND ${canConfirm}) AS "awaitingMyHandoverAgreement",
  p.title AS "postTitle",
  ${handoverStage} AS "handoverStage",
  ${updatedAt} AS "updatedAt"`;
const conversations = `public.claim_conversations c
  JOIN public.posts p ON p.post_id = c.post_id
  JOIN public.post_interactions i
    ON (i.interaction_kind, i.interaction_id, i.post_id) = (CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'response' END,
      COALESCE(c.claim_id, c.response_id), c.post_id)
  LEFT JOIN public.post_returns r ON r.post_id = p.post_id AND r.status = 'pending'
    AND (r.interaction_kind, r.interaction_id) = (i.interaction_kind, i.interaction_id)
  WHERE (i.status IN ('approved', 'accepted') OR (i.status = 'withdrawn' AND c.match_cancelled_at IS NOT NULL))
    AND ($1 = p.author_account_id OR $1 = i.sender_account_id)`;
const messageColumns = `message_id AS "messageId", conversation_id AS "conversationId",
  sender_account_id AS "senderId", text, sent_at AS "sentAt"`;

function requirePathId(id: string) {
  if (!id || id.includes('\0')) throw new OperationError(400);
}

async function participantConversation({ client, accountId }: SessionContext, id: string, lock: false | true | 'write') {
  requirePathId(id);
  const { rows: [chat] } = await client.query<Conversation & {
    author: string; sender: string; viewerIsFinder: boolean; ownershipConfirmed: boolean; historyBefore: Date | null; historyExpired: boolean; postStatus: string; requestId: string | null;
  }>(`SELECT ${conversationColumns},
      p.author_account_id AS author, i.sender_account_id AS sender, ${viewerIsFinder} AS "viewerIsFinder",
      (c.ownership_confirmed_at IS NOT NULL) AS "ownershipConfirmed", p.chat_history_before AS "historyBefore",
      p.status AS "postStatus", r.request_id AS "requestId",
      ${historyExpired} AS "historyExpired"
    FROM ${conversations} AND c.conversation_id = $2
    ${lock === 'write' ? 'FOR UPDATE OF p' : lock ? 'FOR SHARE OF p' : ''}`, [accountId, id]);
  if (!chat) throw new OperationError(404);
  return chat;
}

export async function listConversations(context: SessionContext, query: ChatQuery, secret: string) {
  const { client, accountId } = context;
  const position = pagePosition(query, secret, ['listConversations', accountId, 'updatedAt:conversationId:desc']);
  if (!position) throw new OperationError(400);
  const { limit, after, encode } = position;
  if (query.preview !== undefined && query.preview !== 'true' && query.preview !== 'false') throw new OperationError(400);
  // Seek one visible message per conversation only after limiting the page.
  const { rows } = await client.query<Conversation & {
    lastMessageId: string | null; lastSentAt: Date | null; preview: string | null;
  }>(`
    SELECT chats.*, latest.message_id AS "lastMessageId", latest.sent_at AS "lastSentAt", latest.preview
    FROM (
      SELECT ${conversationColumns}, p.chat_history_before, ${historyExpired} AS expired
      FROM ${conversations}
        AND ($2::timestamptz IS NULL OR (${updatedAt}, c.conversation_id) < ($2, $3::text))
      ORDER BY "updatedAt" DESC, c.conversation_id DESC LIMIT $4
    ) chats
    LEFT JOIN LATERAL (
      SELECT message_id, sent_at,
        CASE WHEN $5::boolean AND chats."readOnlyReason" IS NULL THEN left(text, 160) END AS preview
      FROM public.conversation_messages
      WHERE conversation_id = chats."conversationId" AND NOT chats.expired
        AND sent_at > COALESCE(chats.chat_history_before, '-infinity'::timestamptz)
      ORDER BY sent_at DESC, message_id DESC LIMIT 1
    ) latest ON true
    ORDER BY chats."updatedAt" DESC, chats."conversationId" DESC`,
  [accountId, after?.[0], after?.[1], limit + 1, query.preview === 'true']);
  return page(rows, limit, row => ({
    ...conversationSummary(row),
    lastMessage: row.lastMessageId ? { messageId: row.lastMessageId, sentAt: row.lastSentAt,
      ...(row.preview && { preview: row.preview }) } : null,
  }), row => encode(row.updatedAt, row.conversationId));
}

function conversationSummary({ conversationId, postId, interactionId, interactionType, mode, updatedAt,
  canCancelMatch, readOnlyReason, handoverCompleted, canAgreeHandover, myHandoverAgreement,
  awaitingMyHandoverAgreement, postTitle, handoverStage }: Conversation) {
  return { conversationId, postId, interactionId, interactionType, mode, updatedAt,
    canCancelMatch, ...(readOnlyReason && { readOnlyReason }), ...(postTitle && { postTitle }),
    ...(handoverStage && { handoverStage }),
    ...(handoverCompleted && { handoverCompleted }), ...(canAgreeHandover && { canAgreeHandover }),
    ...(myHandoverAgreement && { myHandoverAgreement }), ...(awaitingMyHandoverAgreement && { awaitingMyHandoverAgreement }) };
}

export async function getConversation(context: SessionContext, id: string) {
  const chat = await participantConversation(context, id, false);
  // The join already establishes membership of the accepted match. Read both
  // views from one snapshot so a concurrent confirmation cannot split them.
  const isAuthor = chat.author === context.accountId;
  return { ...conversationSummary(chat),
    returnActions: chat.readOnlyReason ? undefined : {
      isAuthor, canClose: isAuthor && chat.postStatus === 'open', canStartReturn: false,
      canReopen: false, activeReturnRequestId: chat.requestId,
    } };
}

export async function agreeConversationHandover(context: SessionContext, id: string, body: unknown) {
  const { step } = bodyRecord(body, ['step']);
  if (step !== 'identify' && step !== 'agreeToReturn' && step !== 'confirmReceipt') throw new OperationError(400);

  // Serialize decisions with submissions, approvals, competing returns and cancellation.
  await participantConversation(context, id, 'write');
  const chat = await participantConversation(context, id, false);
  const conflict = new OperationError(409);
  if (chat.readOnlyReason || chat.viewerIsFinder !== (step === 'agreeToReturn')) throw conflict;
  const stage = chat.handoverStage;
  const recorded = step === 'identify' ? chat.ownershipConfirmed
    : step === 'agreeToReturn' ? chat.ownershipConfirmed && Boolean(chat.requestId || chat.handoverCompleted)
    : chat.ownershipConfirmed && chat.handoverCompleted;
  if (recorded) return getConversation(context, id);
  if (stage !== step || (step === 'confirmReceipt' && !chat.requestId)) throw conflict;

  if (step === 'identify') {
    await context.client.query(`
      UPDATE public.claim_conversations SET ownership_confirmed_at = statement_timestamp(), updated_at = statement_timestamp()
      WHERE conversation_id = $1`, [id]);
  } else if (step === 'agreeToReturn') {
    const claim = chat.interactionType === 'claim';
    await startConversationReturn(context, chat.postId, {
      kind: claim ? 'claim' : 'response', id: chat.interactionId, owner: claim ? chat.sender : chat.author,
    });
  } else {
    await changeReturn(context, chat.postId, chat.requestId!);
  }
  return getConversation(context, id);
}

export async function cancelConversationMatch(context: SessionContext, id: string) {
  // The post lock serializes cancellation, sending, new match decisions and return completion.
  await participantConversation(context, id, 'write');
  const chat = await participantConversation(context, id, false);
  if (chat.readOnlyReason === 'matchCancelled') return conversationSummary(chat);
  if (!chat.canCancelMatch) throw new OperationError(409);

  const { client } = context;
  const kind = chat.interactionType === 'claim' ? 'claim' : 'response';
  const { rows: [{ at }] } = await client.query<{ at: Date }>(
    'SELECT clock_timestamp()::timestamptz(3) AS at');
  const { rowCount: cancelledReturns } = await client.query(`
    UPDATE public.post_returns SET status = 'cancelled', finished_at = $4
    WHERE post_id = $1 AND interaction_kind = $2 AND interaction_id = $3 AND status = 'pending'`,
  [chat.postId, kind, chat.interactionId, at]);
  if (chat.postStatus === 'pendingReturnConfirmation') {
    if (!cancelledReturns) throw new OperationError(409);
    await client.query(`
      UPDATE public.posts SET status = 'open', lifecycle_changed_at = $2 WHERE post_id = $1`, [chat.postId, at]);
  }
  await client.query(`
    UPDATE public.post_interactions SET status = 'withdrawn'
    WHERE post_id = $1 AND interaction_kind = $2 AND interaction_id = $3`, [chat.postId, kind, chat.interactionId]);
  await client.query(`
    UPDATE public.claim_conversations SET match_cancelled_at = $2 WHERE conversation_id = $1`, [id, at]);
  return conversationSummary(await participantConversation(context, id, false));
}

export async function getConversationVerification(context: SessionContext, id: string) {
  const chat = await participantConversation(context, id, true);
  if (chat.interactionType === 'finderResponse') return { viewerRole: null, state: 'notApplicable', pairs: [] };
  const viewerRole = chat.author === context.accountId ? 'postAuthor' : 'claimant';
  if (chat.historyExpired) return { viewerRole, state: 'expired', pairs: [] };
  const { rows: [submission] } = await context.client.query<{ expired: boolean; locked: boolean }>(`
    SELECT ($3::timestamptz IS NOT NULL AND c.submitted_at <= $3) AS expired,
      (p.first_claim_at IS NOT NULL AND NOT p.verification_history_unresolved) AS locked
    FROM public.post_interactions c JOIN public.posts p ON p.post_id = c.post_id
    WHERE c.post_id = $1 AND c.claim_id = $2`, [chat.postId, chat.interactionId, chat.historyBefore]);
  if (submission?.expired) return { viewerRole, state: 'expired', pairs: [] };
  if (!submission?.locked) return { viewerRole, state: 'unavailable', pairs: [] };
  const { rows } = await context.client.query<{
    questionId: string; questionText: string; answerText: string | null;
  }>(`SELECT q.question_id AS "questionId", q.text AS "questionText", a.answer AS "answerText"
    FROM public.post_interactions c
    JOIN public.published_verification_questions q ON q.post_id = c.post_id
    LEFT JOIN public.claim_verification_answers a
      ON (a.post_id, a.claim_id, a.question_id) = (c.post_id, c.claim_id, q.question_id)
    WHERE c.post_id = $1 AND c.claim_id = $2
    ORDER BY q.position`, [chat.postId, chat.interactionId]);
  if (!rows.length || rows.some(row => row.answerText === null)) return { viewerRole, state: 'unavailable', pairs: [] };
  return { viewerRole, state: 'available', pairs: rows };
}

export async function listMessages(context: SessionContext, id: string, query: ChatQuery, secret: string) {
  const { client, accountId } = context;
  const { historyBefore, historyExpired } = await participantConversation(context, id, true);
  const position = pagePosition(query, secret, ['listMessages', accountId, id, 'sentAt:messageId:desc']);
  if (!position) throw new OperationError(400);
  if (historyExpired) return { items: [], nextCursor: null };
  const { limit, after, encode } = position;
  const { rows } = await client.query<Message>(`
    SELECT ${messageColumns} FROM public.conversation_messages
    WHERE conversation_id = $1 AND ($2::timestamptz IS NULL OR sent_at > $2)
      AND ($3::timestamptz IS NULL OR (sent_at, message_id) < ($3, $4::text))
    ORDER BY sent_at DESC, message_id DESC LIMIT $5`, [id, historyBefore, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, row => row, row => encode(row.sentAt, row.messageId));
}

export async function getMessage(context: SessionContext, id: string, messageId: string) {
  requirePathId(messageId);
  const { historyBefore, historyExpired } = await participantConversation(context, id, true);
  if (historyExpired) throw new OperationError(404);
  const { rows: [message] } = await context.client.query<Message>(`
    SELECT ${messageColumns} FROM public.conversation_messages
    WHERE conversation_id = $1 AND message_id = $2 AND ($3::timestamptz IS NULL OR sent_at > $3)`,
  [id, messageId, historyBefore]);
  if (!message) throw new OperationError(404);
  return message;
}

export async function sendMessage(context: SessionContext, id: string, body: unknown) {
  const { client, accountId } = context;
  await participantConversation(context, id, true);
  const { mode } = await participantConversation(context, id, false);
  if (mode === 'readOnly') throw new OperationError(409);
  const text = requiredText(bodyRecord(body, ['text']).text, 'text', 1, 2000);
  const { rows: [message] } = await client.query<Message>(`
    INSERT INTO public.conversation_messages (message_id, conversation_id, sender_account_id, text, sent_at)
    VALUES ($1, $2, $3, $4, clock_timestamp()) RETURNING ${messageColumns}`, [randomUUID(), id, accountId, text]);
  await client.query(`
    UPDATE public.claim_conversations SET updated_at = GREATEST(updated_at, $2)
    WHERE conversation_id = $1`, [id, message.sentAt]);
  return message;
}
