import type { Conversation, Message } from '../claim-chat-api';

export type History = { conversation: Conversation; messages: Message[]; olderCursor: string | null };

export function latestHistory(history: History | undefined, conversation: Conversation, page: {
  items: Message[]; nextCursor: string | null;
}): History {
  const ids = new Set(page.items.map(message => message.messageId));
  if (!history || !history.messages.some(message => ids.has(message.messageId))) {
    return { conversation, messages: page.items, olderCursor: page.nextCursor };
  }
  // A concurrent send may have returned before a refresh that started earlier.
  const merged = [...page.items, ...history.messages.filter(message => !ids.has(message.messageId))];
  merged.sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.messageId.localeCompare(a.messageId));
  return { conversation, messages: merged, olderCursor: history.olderCursor };
}
