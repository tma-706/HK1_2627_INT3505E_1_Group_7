import { requireNativeModule } from 'expo';
import { getRandomBytes } from 'expo-crypto';
import type { LocalSession } from '../identity-api';
import { offlineDb } from './storage';

const nativePassword = requireNativeModule<{ derive(password: string, salt: string): Promise<string> }>('OfflinePasswordModule');

let currentSession: LocalSession | undefined;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function passwordHash(password: string, salt: string) {
  return nativePassword.derive(password.normalize('NFC'), salt);
}

export function passwordMatches(actual: string, expected: string) {
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export function newSalt() {
  return Array.from(getRandomBytes(16), byte => byte.toString(16).padStart(2, '0')).join('');
}

function createSession(accountId: string): LocalSession {
  // Each byte supplies six unbiased bits, matching the token shape used by Mobile.
  const accessToken = Array.from(getRandomBytes(43), byte => alphabet[byte & 63]).join('');
  return { accountId, accessToken, tokenType: 'Bearer', role: 'member' };
}

export function restoreSession() {
  if (currentSession) return currentSession;
  const saved = offlineDb().getFirstSync<{ account_id: string }>('SELECT account_id FROM current_account WHERE slot = 1');
  if (saved) currentSession = createSession(saved.account_id);
  return currentSession;
}

export function issueSession(accountId: string) {
  const session = createSession(accountId);
  offlineDb().runSync(
    'INSERT INTO current_account (slot, account_id) VALUES (1, ?) ON CONFLICT(slot) DO UPDATE SET account_id = excluded.account_id',
    accountId,
  );
  currentSession = session;
  return session;
}

export function sessionOwner(token: string) {
  if (currentSession?.accessToken === token) return currentSession.accountId;
}

export function revokeSession(token: string) {
  if (currentSession?.accessToken !== token) return;
  offlineDb().runSync('DELETE FROM current_account WHERE slot = 1');
  currentSession = undefined;
}
