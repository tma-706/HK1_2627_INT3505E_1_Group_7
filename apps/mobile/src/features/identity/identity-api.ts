import { gateway, gatewayFetch } from '../../shared/api/gateway';
import type { IdentityRequests, PasswordSession } from './identity-api.generated';

export type LocalSession = PasswordSession;

export function isSession(value: unknown): value is LocalSession {
  if (typeof value !== 'object' || value === null) return false;
  const session = value as Partial<LocalSession>;
  return typeof session.accountId === 'string' && Boolean(session.accountId)
    && (session.role === 'member' || session.role === 'admin')
    && typeof session.accessToken === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(session.accessToken)
    && session.tokenType === 'Bearer'
    && typeof session.expiresAt === 'string' && Date.parse(session.expiresAt) > Date.now();
}

async function post(path: string, body: object, signal: AbortSignal) {
  return gatewayFetch(gateway(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, application/problem+json' },
    signal,
    body: JSON.stringify(body),
  });
}

export async function login(body: IdentityRequests['createPasswordSession'], signal: AbortSignal) {
  const response = await post('auth/sessions', body, signal);
  const retryAfter = Number(response.headers.get('Retry-After'));
  if (response.status !== 200) return { response, retryAfter };
  const session: unknown = await response.json();
  if (!isSession(session)) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  return { response, retryAfter, session };
}

export async function revoke(accessToken: string, signal: AbortSignal) {
  return gatewayFetch(gateway('auth/sessions/current'), {
    method: 'DELETE', signal, headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function register(body: IdentityRequests['registerAccount'], signal: AbortSignal) {
  return post('accounts', body, signal);
}

export function requestVerificationEmail(body: IdentityRequests['requestVerificationEmail'], signal: AbortSignal) {
  return post('email-verification-requests', body, signal);
}

export function verifyAccountEmail(body: IdentityRequests['verifyAccountEmail'], signal: AbortSignal) {
  return post('email-verifications', body, signal);
}

export function requestPasswordReset(body: IdentityRequests['requestPasswordReset'], signal: AbortSignal) {
  return post('password-reset-requests', body, signal);
}

export function resetPassword(body: IdentityRequests['resetPassword'], signal: AbortSignal) {
  return post('password-resets', body, signal);
}

export function emailVerificationToken(link: string) {
  return /^campus-lost-found(?:-staging)?:\/\/verify-email\/?#token=([A-Za-z0-9_-]{43})$/.exec(link.trim())?.[1];
}

export function passwordResetLink(link: string): { token?: string } | undefined {
  const value = link.trim();
  if (!/^campus-lost-found(?:-staging)?:\/\/reset-password\/?(?:[?#]|$)/.test(value)) return undefined;
  return { token: /^campus-lost-found(?:-staging)?:\/\/reset-password\/?#token=([A-Za-z0-9_-]{43})$/.exec(value)?.[1] };
}
