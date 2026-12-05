import { randomUUID } from 'node:crypto';
import { page, pagePosition } from '../pagination.js';
import type { DraftContext } from '../posts/draft-http.js';
import { bodyRecord, DraftError, requiredText } from '../posts/draft-policy.js';

type ChatQuery = { cursor?: unknown; limit?: unknown };
type Conversation = {
  conversationId: string;
  postId: string;
  interactionId: string;
  interactionType: 'claim';
  mode: 'readOnly' | 'readWrite';
  updatedAt: Date;
};
type Message = { messageId: string; conversationId: string; senderId: string; text: string; sentAt: Date };

const updatedAt = 'GREATEST(c.updated_at, p.chat_read_only_since)';
const conversationColumns = `c.conversation_id AS "conversationId", c.post_id AS "postId",
  c.claim_id AS "interactionId", 'claim' AS "interactionType",
  CASE WHEN p.status IN ('closed', 'returned') THEN 'readOnly' ELSE 'readWrite' END AS mode,
  ${updatedAt} AS "updatedAt"`;
const conversations = `public.claim_conversations c
  JOIN public.posts p ON p.post_id = c.post_id
  JOIN public.post_interactions i
    ON (i.interaction_kind, i.interaction_id, i.post_id) = ('claim', c.claim_id, c.post_id)
  WHERE i.status = 'approved' AND ($1 = p.author_account_id OR $1 = i.sender_account_id)`;
const messageColumns = `message_id AS "messageId", conversation_id AS "conversationId",
  sender_account_id AS "senderId", text, sent_at AS "sentAt"`;

function requirePathId(id: string) {
  if (!id || id.includes('\0')) throw new DraftError(400);
}

async function participantConversation({ client, accountId }: DraftContext, id: string, lock: boolean) {
  requirePathId(id);
  const { rows: [chat] } = await client.query<Conversation & {
    counterpart: string; historyBefore: Date | null; historyExpired: boolean;
  }>(`SELECT ${conversationColumns},
      CASE WHEN $1 = p.author_account_id THEN i.sender_account_id ELSE p.author_account_id END AS counterpart,
      p.chat_history_before AS "historyBefore",
      COALESCE(p.chat_read_only_since + interval '12 months' <= clock_timestamp(), false) AS "historyExpired"
    FROM ${conversations} AND c.conversation_id = $2
    ${lock ? 'FOR SHARE OF p, i' : ''}`, [accountId, id]);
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
  const { conversationId, postId, interactionId, interactionType, mode, updatedAt } =
    await participantConversation(context, id, false);
  return { conversationId, postId, interactionId, interactionType, mode, updatedAt };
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
  return message;
}
