import { File, Paths } from 'expo-file-system';
import { listConversations, listMessages, type Message } from './claim-chat-api';

type Position = Pick<Message, 'sentAt' | 'messageId'>;
const positions = new Map<string, Record<string, Position>>();
const listeners = new Set<() => void>();

function file(accountId: string) {
  return new File(Paths.document, `message-read-${encodeURIComponent(accountId)}.json`);
}

function readPositions(accountId: string) {
  const existing = positions.get(accountId);
  if (existing) return existing;
  let saved: Record<string, Position> = {};
  try {
    const storage = file(accountId);
    if (storage.exists) saved = JSON.parse(storage.textSync());
  } catch {
    // Keep read state in memory when storage is unavailable.
  }
  positions.set(accountId, saved);
  return saved;
}

function isAfter(message: Position, previous?: Position) {
  return !previous || message.sentAt > previous.sentAt
    || (message.sentAt === previous.sentAt && message.messageId > previous.messageId);
}

export function subscribeMessageReads(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function markConversationRead(accountId: string, message: Message) {
  const previous = readPositions(accountId);
  if (!isAfter(message, previous[message.conversationId])) return;
  const next = { ...previous, [message.conversationId]: { sentAt: message.sentAt, messageId: message.messageId } };
  positions.set(accountId, next);
  try {
    const storage = file(accountId);
    if (!storage.exists) storage.create();
    storage.write(JSON.stringify(next));
  } catch {
    // The in-memory position still applies for this session.
  }
  listeners.forEach(listener => listener());
}

export type UnreadMessages = Record<string, number>;
export type CachedCount = { updatedAt: string; position?: Position; count: number };

export async function loadUnreadMessages(accountId: string, token: string, signal: AbortSignal,
  cache: Map<string, CachedCount>): Promise<UnreadMessages> {
  const result: UnreadMessages = {};
  let cursor: string | null = null;
  do {
    const page = await listConversations(token, cursor, signal);
    for (const conversation of page.items) {
      const id = conversation.conversationId;
      const position = readPositions(accountId)[id];
      const latest = conversation.lastMessage;
      // Older Core versions omit the position. Keep the paged fallback for them.
      if (latest === null || (latest && !isAfter(latest, position))) {
        result[id] = 0;
        cache.delete(id);
        continue;
      }
      const cached = cache.get(id);
      if (cached && cached.updatedAt === conversation.updatedAt && cached.position === position) {
        result[id] = cached.count;
        continue;
      }
      let count = 0;
      let messageCursor: string | null = null;
      do {
        const messages = await listMessages(token, id, messageCursor, signal);
        const unread = messages.items.filter(message => isAfter(message, position));
        count += unread.filter(message => message.senderId !== accountId).length;
        messageCursor = unread.length === messages.items.length && messages.nextCursor !== messageCursor
          ? messages.nextCursor : null;
      } while (messageCursor);
      result[id] = count;
      cache.set(id, { updatedAt: conversation.updatedAt, position, count });
    }
    const next: string | null = page.nextCursor;
    cursor = next === cursor ? null : next;
  } while (cursor);
  return result;
}
