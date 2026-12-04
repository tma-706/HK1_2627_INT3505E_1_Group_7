import { randomUUID } from 'expo-crypto';
import { draftText } from '@lost-found/post-rules/text';
import { abortIfNeeded, OfflineError, reply, row, text, type Context, type Input } from './request';
import { issueSession, newSalt, passwordHash, passwordMatches, sessionOwner } from './session';
import { offlineDb } from './storage';

type Account = { id: string; email: string; display_name: string; avatar_uri: string | null; salt: string; password_hash: string };

const emailPattern = /^[^\s@]+@[^\s@]+$/;
const contact = /[^\s@]+@[^\s@]+|(?:https?:\/\/|www\.)|[\p{L}\p{N}-]+\.(?:com|net|org|edu|gov|io|vn|me|info)(?=\W|$)|(?:\p{Nd}[.\s()+-]*){8,}/iu;

function profile(account: Account) {
  return { accountId: account.id, email: account.email, displayName: account.display_name, avatarUrl: account.avatar_uri };
}

function readAccount(id: string) {
  return row(offlineDb().getFirstSync<Account>('SELECT * FROM accounts WHERE id = ?', id));
}

export function publicAuthor(id: string) {
  const account = row(offlineDb().getFirstSync<Pick<Account, 'display_name' | 'avatar_uri'>>(
    'SELECT display_name, avatar_uri FROM accounts WHERE id = ?', id,
  ));
  return { displayName: account.display_name, avatarUrl: account.avatar_uri ?? undefined };
}

function validPassword(value: unknown): value is string {
  return draftText(value, 15, 128);
}

export async function registerOrLogin(path: 'accounts' | 'auth/sessions', input: Input, signal?: AbortSignal | null) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!emailPattern.test(email) || email.length > 254) throw new OfflineError(400, 'email');
  const account = offlineDb().getFirstSync<Account>('SELECT * FROM accounts WHERE email = ?', email);
  if (path === 'accounts') {
    if (account) throw new OfflineError(409, 'email');
    if (!validPassword(input.password)) throw new OfflineError(400, 'password');
    const salt = newSalt();
    const hash = await passwordHash(input.password, salt);
    abortIfNeeded(signal);
    const result = offlineDb().runSync('INSERT OR IGNORE INTO accounts (id, email, salt, password_hash) VALUES (?, ?, ?, ?)',
      randomUUID(), email, salt, hash);
    if (!result.changes) throw new OfflineError(409, 'email');
    return reply(201);
  }
  if (!account || typeof input.password !== 'string' || [...input.password].length > 128 ||
      !passwordMatches(await passwordHash(input.password, account.salt), account.password_hash)) throw new OfflineError(401);
  abortIfNeeded(signal);
  return reply(200, issueSession(account.id));
}

export async function profileSettings(path: 'me/profile' | 'me/password', { method, input, owner, signal, token }: Context) {
  const account = readAccount(owner);
  if (path === 'me/profile') {
    if (method === 'GET') return reply(200, profile(account));
    if (method !== 'PATCH') throw new OfflineError(404);
    const name = input.displayName === undefined ? account.display_name : text(input.displayName, 'displayName', 50);
    if (contact.test(name.normalize('NFKC'))) throw new OfflineError(400, 'displayName', 'Tên không được chứa thông tin liên hệ.');
    const avatar = input.avatarUploadId === undefined ? account.avatar_uri : input.avatarUploadId === null ? null :
      row(offlineDb().getFirstSync<{ uri: string }>('SELECT uri FROM media WHERE id = ? AND owner = ? AND draft_id IS NULL',
        text(input.avatarUploadId, 'avatarUploadId', 100), owner)).uri;
    offlineDb().runSync('UPDATE accounts SET display_name = ?, avatar_uri = ? WHERE id = ?', name, avatar, owner);
    return reply(200, profile(readAccount(owner)));
  }
  if (method !== 'PUT') throw new OfflineError(404);
  const { currentPassword, newPassword } = input;
  if (!validPassword(newPassword) || typeof currentPassword !== 'string' || [...currentPassword].length > 128 ||
    currentPassword.normalize('NFC') === newPassword.normalize('NFC')) throw new OfflineError(422, 'newPassword');
  if (!passwordMatches(await passwordHash(currentPassword, account.salt), account.password_hash)) {
    throw new OfflineError(422, 'currentPassword', 'Mật khẩu hiện tại chưa đúng.');
  }
  const salt = newSalt();
  const hash = await passwordHash(newPassword, salt);
  abortIfNeeded(signal);
  if (sessionOwner(token) !== owner) throw new OfflineError(401);
  const result = offlineDb().runSync('UPDATE accounts SET salt = ?, password_hash = ? WHERE id = ? AND password_hash = ?',
    salt, hash, owner, account.password_hash);
  if (!result.changes) throw new OfflineError(409);
  return reply(204);
}
