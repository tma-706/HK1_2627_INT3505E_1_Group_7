import { Platform } from 'react-native';
import { gateway, gatewayFetch, gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { isSession } from './identity-api';
import type { IdentityRequests } from './identity-api.generated';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
export const googleEnabled = Platform.OS === 'android' && Boolean(webClientId);

export class GoogleRequestError extends Error {
  constructor(readonly status: number, readonly code?: string, readonly retryAfter?: number) {
    super('Google operation did not complete.');
  }
}

async function post(path: string, signal: AbortSignal, body?: object) {
  const operation = new AbortController();
  const abort = () => operation.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, gatewayReadTimeoutMs);
  try {
    const response = await gatewayFetch(gateway(path), {
      method: 'POST', signal: operation.signal,
      headers: {
        Accept: 'application/json, application/problem+json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const code = data && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : undefined;
      const seconds = Number(response.headers.get('Retry-After'));
      throw new GoogleRequestError(response.status, code, Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined);
    }
    return data;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

function object(data: unknown) {
  if (!data || typeof data !== 'object') throw new Error('Phản hồi Google không hợp lệ.');
  return data as Record<string, unknown>;
}

let pickerOpen = false;
export async function selectGoogle(signal: AbortSignal) {
  if (!googleEnabled || pickerOpen) return;
  pickerOpen = true;
  try {
    const data = await post('auth/google/challenges', signal);
    const { challenge, nonce } = object(data);
    const opaque = /^[A-Za-z0-9_-]{43}$/;
    if (typeof challenge !== 'string' || !opaque.test(challenge) || typeof nonce !== 'string' || !opaque.test(nonce)) {
      throw new Error('Lượt xác thực không hợp lệ.');
    }
    const { GoogleOneTapSignIn } = await import('react-native-nitro-google-signin');
    if (signal.aborted) return;
    GoogleOneTapSignIn.configure({ webClientId, nonce, autoSelectOnSignIn: false });
    const selected = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (selected.type === 'cancelled') return;
    if (selected.type !== 'success' || !selected.data?.idToken) throw new Error('Google không khả dụng.');
    const { idToken } = selected.data;
    await GoogleOneTapSignIn.signOut().catch(() => undefined);
    if (!signal.aborted) return { challenge, idToken };
  } finally {
    pickerOpen = false;
  }
}

export type GooglePreview = { confirmation: string; email: string };
export async function continueWithGoogle(input: IdentityRequests['continueWithGoogle'], signal: AbortSignal) {
  const data = object(await post('auth/google/continue', signal, input));
  if (data.status === 'signedIn') return { status: data.status, session: readSession(data.session) } as const;
  if (data.status === 'confirmationRequired' && typeof data.confirmation === 'string' && typeof data.email === 'string') {
    return { status: data.status, confirmation: data.confirmation, email: data.email } as const;
  }
  throw new Error('Phản hồi Google không hợp lệ.');
}

function readSession(data: unknown) {
  if (!isSession(data)) throw new Error('Phiên đăng nhập không hợp lệ.');
  return data;
}

export async function registerGoogleAccount(input: IdentityRequests['registerGoogleAccount'], signal: AbortSignal) {
  return readSession(await post('accounts/google', signal, input));
}
