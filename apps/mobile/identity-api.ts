import type { PublicPost } from '@lost-found/public-feed';
import type { IdentityRequests, PasswordSession } from './identity-api.generated';

export type LocalSession = Omit<PasswordSession, 'expiresAt'>;

export const localGateway = 'https://lost-found.invalid';
const localApi = localGateway + '/api/v1/';

export function gateway(path: string) {
  return localApi + path;
}

let localFetch: ((url: string, options?: RequestInit) => Promise<Response>) | undefined;
export function registerLocalGateway(transport: typeof localFetch) {
  localFetch = transport;
}

export function gatewayFetch(url: string, options?: RequestInit) {
  if (!localFetch || !url.startsWith(localApi)) {
    return Promise.reject(new Error('Cơ sở dữ liệu trên thiết bị chưa sẵn sàng.'));
  }
  return localFetch(url, options);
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
  const session: LocalSession = await response.json();
  if (!session || typeof session.accountId !== 'string' || !session.accountId
    || (session.role !== 'member' && session.role !== 'admin')
    || typeof session.accessToken !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(session.accessToken)
    || session.tokenType !== 'Bearer') {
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
