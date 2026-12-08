import { getReturnRequest } from '../posts/post-returns.js';
import { randomUUID } from 'node:crypto';
import { enqueuePush } from '../push/outbox.js';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from '../posts/draft-http.js';
import { bodyRecord, DraftError, requiredText } from '../posts/draft-policy.js';

type ChatQuery = { cursor?: unknown; limit?: unknown };
type Conversation = {
  conversationId: string;
  postId: string;
  interactionId: string;
  interactionType: 'claim' | 'finderResponse';
  mode: 'readOnly' | 'readWrite';
  updatedAt: Date; postTitle: string; needsReturnConfirmation: boolean;
};
type Message = { messageId: string; conversationId: string; senderId: string; text: string; sentAt: Date };

const readonlySince = `COALESCE(r.finished_at, CASE WHEN r.deadline_at <= clock_timestamp() THEN r.deadline_at END,
  p.chat_read_only_since, CASE WHEN i.end_reason = 'legacyUnresolved' THEN c.updated_at END)`;
const updatedAt = `GREATEST(c.updated_at, ${readonlySince})`;
const conversationColumns = `c.conversation_id AS "conversationId", c.post_id AS "postId",
  COALESCE(c.claim_id, c.response_id) AS "interactionId",
  CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'finderResponse' END AS "interactionType",
  CASE WHEN ${readonlySince} IS NOT NULL OR p.status IN ('closed', 'returned') THEN 'readOnly' ELSE 'readWrite' END AS mode,
  p.title AS "postTitle",
  COALESCE(r.status = 'pending' AND r.deadline_at > clock_timestamp() AND
    CASE WHEN $1 = r.initiator_id THEN r.initiator_confirmed_at IS NULL AND
      (r.counterpart_confirmed_at IS NOT NULL OR r.deadline_at <= clock_timestamp() + interval '24 hours')
    ELSE r.counterpart_confirmed_at IS NULL AND
      (r.initiator_confirmed_at IS NOT NULL OR r.deadline_at <= clock_timestamp() + interval '24 hours') END,
    false) AS "needsReturnConfirmation",
  ${updatedAt} AS "updatedAt"`;
const conversations = `public.claim_conversations c
  JOIN public.posts p ON p.post_id = c.post_id
  JOIN public.post_interactions i
    ON (i.interaction_kind, i.interaction_id, i.post_id) = (CASE WHEN c.claim_id IS NOT NULL THEN 'claim' ELSE 'response' END,
      COALESCE(c.claim_id, c.response_id), c.post_id)
  LEFT JOIN LATERAL (
    SELECT * FROM public.post_returns r WHERE (r.interaction_kind, r.interaction_id, r.post_id)
      = (i.interaction_kind, i.interaction_id, i.post_id)
    ORDER BY (r.status = 'pending') DESC, COALESCE(r.finished_at, r.started_at) DESC, r.request_id DESC LIMIT 1
  ) r ON true
  WHERE ($1 = p.author_account_id OR $1 = i.sender_account_id)`;
const messageColumns = `message_id AS "messageId", conversation_id AS "conversationId",
  sender_account_id AS "senderId", text, sent_at AS "sentAt"`;

function requirePathId(id: string) {
  if (!id || id.includes('\0')) throw new DraftError(400);
}

async function participantConversation({ client, accountId }: DraftContext, id: string, lock: boolean) {
  requirePathId(id);
  if (lock) {
    const locked = await client.query(`SELECT p.post_id FROM ${conversations}
      AND c.conversation_id = $2 FOR SHARE OF p`, [accountId, id]);
    if (!locked.rowCount) throw new DraftError(404);
  }
  const { rows: [chat] } = await client.query<Conversation & {
    counterpart: string; author: string; requestId: string | null; historyBefore: Date | null; historyExpired: boolean;
  }>(`SELECT ${conversationColumns},
      CASE WHEN $1 = p.author_account_id THEN i.sender_account_id ELSE p.author_account_id END AS counterpart,
      p.author_account_id AS author, p.chat_history_before AS "historyBefore",
      r.request_id AS "requestId", COALESCE((${readonlySince}) + interval '12 months' <= clock_timestamp(), false) AS "historyExpired"
    FROM ${conversations} AND c.conversation_id = $2`, [accountId, id]);
  if (!chat) throw new DraftError(404);
  return chat;
}

export async function listConversations(context: DraftContext, query: ChatQuery, secret: string) {
  const { client, accountId } = context;
  const position = pagePosition(query, secret, ['listConversations', accountId, 'updatedAt:conversationId:desc']);
  if (!position) throw new DraftError(400);
  const { limit, after, encode } = position;
  const { rows } = await client.query<Conversation>(`
    SELECT ${conversationColumns} FROM ${conversations}
      AND ($2::timestamptz IS NULL OR (${updatedAt}, c.conversation_id) < ($2, $3::text))
    ORDER BY "updatedAt" DESC, c.conversation_id DESC LIMIT $4`, [accountId, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, row => row, row => encode(row.updatedAt, row.conversationId));
}

export async function getConversation(context: DraftContext, id: string) {
  const { conversationId, postId, interactionId, interactionType, mode, updatedAt, postTitle, needsReturnConfirmation, requestId } =
    await participantConversation(context, id, true);
  const returnRequest = requestId ? await getReturnRequest(context, postId, requestId) : null;
  const ended = returnRequest && returnRequest.status !== 'pending';
  return { conversationId, postId, interactionId, interactionType, mode: ended ? 'readOnly' : mode, updatedAt, postTitle,
    needsReturnConfirmation: !ended && needsReturnConfirmation, returnRequest };
}

export async function getConversationVerification(context: DraftContext, id: string) {
  const chat = await participantConversation(context, id, true);
  if (chat.interactionType === 'finderResponse') return { viewerRole: null, state: 'notApplicable', pairs: [] };
  const viewerRole = chat.author === context.accountId ? 'postAuthor' : 'claimant';
  if (chat.historyExpired) return { viewerRole, state: 'expired', pairs: [] };
  const { rows: [submission] } = await context.client.query<{ expired: boolean; locked: boolean }>(`
    SELECT ($3::timestamptz IS NOT NULL AND c.created_at <= $3) AS expired,
      (p.first_claim_at IS NOT NULL AND NOT p.verification_history_unresolved) AS locked
    FROM public.claim_submissions c JOIN public.posts p ON p.post_id = c.post_id
    WHERE c.post_id = $1 AND c.claim_id = $2`, [chat.postId, chat.interactionId, chat.historyBefore]);
  if (submission?.expired) return { viewerRole, state: 'expired', pairs: [] };
  if (!submission?.locked) return { viewerRole, state: 'unavailable', pairs: [] };
  const { rows } = await context.client.query<{
    questionId: string; questionText: string; answerText: string | null;
  }>(`SELECT q.question_id AS "questionId", q.text AS "questionText", a.answer AS "answerText"
    FROM public.claim_submissions c
    JOIN public.published_verification_questions q ON q.post_id = c.post_id
    LEFT JOIN public.claim_verification_answers a
      ON (a.post_id, a.claim_id, a.question_id) = (c.post_id, c.claim_id, q.question_id)
    WHERE c.post_id = $1 AND c.claim_id = $2
    ORDER BY q.position`, [chat.postId, chat.interactionId]);
  if (!rows.length || rows.some(row => row.answerText === null)) return { viewerRole, state: 'unavailable', pairs: [] };
  return { viewerRole, state: 'available', pairs: rows };
}

export async function listMessages(context: DraftContext, id: string, query: ChatQuery, secret: string) {
  const { client, accountId } = context;
  const { historyBefore, historyExpired } = await participantConversation(context, id, true);
  const position = pagePosition(query, secret, ['listMessages', accountId, id, 'sentAt:messageId:desc']);
  if (!position) throw new DraftError(400);
  if (historyExpired) return { items: [], nextCursor: null };
  const { limit, after, encode } = position;
  const { rows } = await client.query<Message>(`
    SELECT ${messageColumns} FROM public.conversation_messages
    WHERE conversation_id = $1 AND ($2::timestamptz IS NULL OR sent_at > $2)
      AND ($3::timestamptz IS NULL OR (sent_at, message_id) < ($3, $4::text))
    ORDER BY sent_at DESC, message_id DESC LIMIT $5`, [id, historyBefore, after?.[0], after?.[1], limit + 1]);
  return page(rows, limit, row => row, row => encode(row.sentAt, row.messageId));
}

export async function getMessage(context: DraftContext, id: string, messageId: string) {
  requirePathId(messageId);
  const { historyBefore, historyExpired } = await participantConversation(context, id, true);
  if (historyExpired) throw new DraftError(404);
  const { rows: [message] } = await context.client.query<Message>(`
    SELECT ${messageColumns} FROM public.conversation_messages
    WHERE conversation_id = $1 AND message_id = $2 AND ($3::timestamptz IS NULL OR sent_at > $3)`,
  [id, messageId, historyBefore]);
  if (!message) throw new DraftError(404);
  return message;
}

export async function sendMessage(context: DraftContext, id: string, body: unknown) {
  const { client, accountId } = context;
  const { mode, counterpart } = await participantConversation(context, id, true);
  if (mode === 'readOnly') throw new DraftError(409);
  const text = requiredText(bodyRecord(body, ['text']).text, 'text', 1, 2000);
  const { rows: [message] } = await client.query<Message>(`
    INSERT INTO public.conversation_messages (message_id, conversation_id, sender_account_id, text, sent_at)
    VALUES ($1, $2, $3, $4, clock_timestamp()) RETURNING ${messageColumns}`, [randomUUID(), id, accountId, text]);
  await client.query(`
    UPDATE public.claim_conversations SET updated_at = GREATEST(updated_at, $2)
    WHERE conversation_id = $1`, [id, message.sentAt]);
  await client.query(`
    INSERT INTO public.activity_notification_outbox (event, resource_id, recipient_account_id, created_at)
    VALUES ('newMessage', $1, $2, $3)`, [message.messageId, counterpart, message.sentAt]);
  await enqueuePush(client, { eventId: message.messageId, recipientId: counterpart, type: 'newMessage' });
  return message;
}
