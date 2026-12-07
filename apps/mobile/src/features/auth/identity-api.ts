import { gateway, gatewayFetch } from '../../api/gateway';
import type { IdentityRequests, PasswordSession } from './identity-api.generated';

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
  const session: PasswordSession = await response.json();
  if (!session || typeof session.accountId !== 'string' || !session.accountId
    || (session.role !== 'member' && session.role !== 'admin')
    || typeof session.accessToken !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(session.accessToken)
    || session.tokenType !== 'Bearer'
    || typeof session.expiresAt !== 'string' || !(Date.parse(session.expiresAt) > Date.now())) {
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

export function resend(body: IdentityRequests['requestVerificationEmail'], signal: AbortSignal) {
  return post('email-verification-requests', body, signal);
}

export function verify(body: IdentityRequests['verifyAccountEmail'], signal: AbortSignal) {
  return post('email-verifications', body, signal);
}
