import { File, Paths } from 'expo-file-system';
import { listNotifications, type Notification } from './claim-chat-api';

const accounts = new Map<string, { current: Set<string>; previous: Set<string> }>();

function readFile(accountId: string, current: boolean) {
  const prefix = current ? 'notification-read-v2' : 'notification-read';
  return new File(Paths.document, `${prefix}-${encodeURIComponent(accountId)}.json`);
}

function readIds(file: File) {
  const ids = new Set<string>();
  try {
    const saved: unknown = file.exists ? JSON.parse(file.textSync()) : [];
    if (Array.isArray(saved)) {
      for (const id of saved) if (typeof id === 'string') ids.add(id);
    }
  } catch {
    // A missing or unreadable file does not prevent opening notifications.
  }
  return ids;
}

function readState(accountId: string) {
  const cached = accounts.get(accountId);
  if (cached) return cached;
  const state = {
    current: readIds(readFile(accountId, true)),
    previous: readIds(readFile(accountId, false)),
  };
  accounts.set(accountId, state);
  return state;
}

export function isNotificationRead(accountId: string, item: Notification) {
  const { current, previous } = readState(accountId);
  return item.read || current.has(notificationKey(item)) ||
    (typeof item.previousNotificationId === 'string' && previous.has(item.previousNotificationId));
}

function notificationKey(item: Notification) {
  return JSON.stringify([item.event, item.notificationId]);
}

export function markNotificationRead(accountId: string, item: Notification) {
  const { current } = readState(accountId);
  const key = notificationKey(item);
  if (current.has(key)) return;
  current.add(key);
  try {
    const file = readFile(accountId, true);
    if (!file.exists) file.create();
    file.write(JSON.stringify([...current]));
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
      const key = notificationKey(item);
      if (!seen.has(key) && !isNotificationRead(accountId, item)) unread++;
      seen.add(key);
    }
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('Cursor thông báo bị lặp.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return unread;
}
