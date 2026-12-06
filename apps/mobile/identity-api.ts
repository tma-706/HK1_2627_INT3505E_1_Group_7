import type { PublicPost } from '@lost-found/public-feed';
import type { IdentityRequests, PasswordSession } from './identity-api.generated';

export type LocalSession = Omit<PasswordSession, 'expiresAt'> & { expiresAt?: string };

export const localGateway = 'https://lost-found.invalid';
const apiPrefix = '/api/v1/';
export let gatewayMode: 'offline' | 'https' = 'offline';
export let gatewayOrigin = localGateway;
export let gatewayReadTimeoutMs = 12_000;

export function configureGateway(mode?: string, origin?: string) {
  if (mode === undefined || mode === 'offline') {
    gatewayMode = 'offline';
    gatewayOrigin = localGateway;
    gatewayReadTimeoutMs = 12_000;
    return;
  }
  if (mode !== 'https' || !origin || !/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
    throw new Error('Cấu hình kết nối phải dùng chế độ offline hoặc địa chỉ HTTPS của Core.');
  }
  const url = new URL(origin);
  if (url.origin === localGateway) throw new Error('Địa chỉ HTTPS của Core không hợp lệ.');
  gatewayMode = mode;
  gatewayOrigin = url.origin;
  gatewayReadTimeoutMs = 75_000;
}

export function gateway(path: string) {
  return gatewayOrigin + apiPrefix + path;
}

let localFetch: ((url: string, options?: RequestInit) => Promise<Response>) | undefined;
export function registerLocalGateway(transport: typeof localFetch) {
  localFetch = transport;
}

export function gatewayFetch(url: string, options?: RequestInit) {
  if (!url.startsWith(gatewayOrigin + apiPrefix)) {
    return Promise.reject(new Error('Địa chỉ API không hợp lệ.'));
  }
  if (gatewayMode === 'https') return fetch(url, { ...options, redirect: 'error' });
  if (!localFetch) {
    return Promise.reject(new Error('Cơ sở dữ liệu trên thiết bị chưa sẵn sàng.'));
  }
  return localFetch(url, options);
}

export function isSession(value: unknown): value is LocalSession {
  if (typeof value !== 'object' || value === null) return false;
  const session = value as Partial<LocalSession>;
  return typeof session.accountId === 'string' && Boolean(session.accountId)
    && (session.role === 'member' || session.role === 'admin')
    && typeof session.accessToken === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(session.accessToken)
    && session.tokenType === 'Bearer'
    && (gatewayMode === 'offline' || (typeof session.expiresAt === 'string' && Date.parse(session.expiresAt) > Date.now()));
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

export async function loadPost(postId: string, accessToken: string | undefined, signal: AbortSignal) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await gatewayFetch(gateway(`posts/${encodeURIComponent(postId)}`), { cache: 'no-store', headers, signal });
  if (response.status === 404) return null;
  if (response.status !== 200) throw new Error('Chưa tải được bài.');
  const post: PublicPost = await response.json();
  if (!post || post.postId !== postId || post.type !== 'found'
    || post.status !== 'open' || post.visibility !== 'visible') throw new Error('Chi tiết bài không hợp lệ.');
  return post;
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

export function emailVerificationToken(link: string) {
  return /^campus-lost-found(?:-staging)?:\/\/verify-email\/?#token=([A-Za-z0-9_-]{43})$/.exec(link.trim())?.[1];
}
