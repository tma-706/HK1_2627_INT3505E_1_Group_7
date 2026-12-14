import { File, Paths } from 'expo-file-system';
import { listNotifications, type Notification } from './claim-chat-api';

const accounts = new Map<string, Set<string>>();

function readFile(accountId: string) {
  return new File(Paths.document, `notification-read-${encodeURIComponent(accountId)}.json`);
}

function readIds(accountId: string) {
  const cached = accounts.get(accountId);
  if (cached) return cached;
  const ids = new Set<string>();
  try {
    const file = readFile(accountId);
    const saved: unknown = file.exists ? JSON.parse(file.textSync()) : [];
    if (Array.isArray(saved)) {
      for (const id of saved) if (typeof id === 'string') ids.add(id);
    }
  } catch {
    // A missing or unreadable file does not prevent opening notifications.
  }
  accounts.set(accountId, ids);
  return ids;
}

export function isInboxNotification(item: Notification) {
  return Boolean(item.postId) && ['newClaim', 'claimDecision', 'returnReminder', 'matchSuggestion'].includes(item.event);
}

export function isNotificationRead(accountId: string, item: Notification) {
  return item.read || readIds(accountId).has(item.notificationId);
}

export function markNotificationRead(accountId: string, item: Notification) {
  if (isNotificationRead(accountId, item)) return;
  const ids = readIds(accountId);
  ids.add(item.notificationId);
  try {
    const file = readFile(accountId);
    if (!file.exists) file.create();
    file.write(JSON.stringify([...ids]));
  } catch {
    // Keep the read state for this app session if storage is unavailable.
  }
}

export async function countUnreadNotifications(accountId: string, token: string, signal: AbortSignal) {
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let unread = 0;
  do {
    if (signal.aborted) throw new Error('Đã hủy tải thông báo.');
    const page = await listNotifications(token, cursor, signal);
    for (const item of page.items) {
      if (isInboxNotification(item) && !seen.has(item.notificationId) && !isNotificationRead(accountId, item)) unread++;
      if (unread >= 100) return 100; // The badge displays 99+.
      seen.add(item.notificationId);
    }
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('Cursor thông báo bị lặp.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return unread;
}
