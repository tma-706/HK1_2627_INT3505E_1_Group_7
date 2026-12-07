import type { PushEventType } from './outbox.js';

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  channelId: string;
  ttl: number;
  data: { type: PushEventType };
};

type PushError = { status: 'error'; code: string };
type Ticket = { status: 'ok'; id: string } | PushError;
type Receipt = { status: 'ok' } | PushError;
export type PushProvider = {
  send(message: PushMessage): Promise<Ticket>;
  receipt(id: string): Promise<Receipt | undefined>;
};

export class PushRequestError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) {
    super(code);
  }
}

const knownCodes = new Set([
  'DeviceNotRegistered', 'MessageRateExceeded', 'MessageTooBig', 'MismatchSenderId', 'InvalidCredentials',
]);

function readResult(result: unknown): { status: 'ok'; id?: string } | PushError {
  const entry = result as { status?: unknown; id?: unknown; details?: { error?: unknown } } | null;
  if (entry?.status === 'ok') {
    return { status: 'ok', id: typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : undefined };
  }
  if (entry?.status === 'error') {
    const code = entry.details?.error;
    return { status: 'error', code: typeof code === 'string' && knownCodes.has(code) ? code : 'ExpoRejected' };
  }
  throw new PushRequestError('ExpoInvalidResponse', true);
}

export function expoPushProvider(accessToken?: string, fetchRequest = fetch): PushProvider {
  async function post(path: 'send' | 'getReceipts', body: object) {
    const response = await fetchRequest('https://exp.host/--/api/v2/push/' + path, {
      method: 'POST',
      headers: {
        Accept: 'application/json', 'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new PushRequestError('ExpoHTTP' + response.status, response.status === 429
        || response.status === 408 || response.status >= 500);
    }
    const envelope = await response.json() as { data?: unknown } | null;
    return envelope?.data;
  }

  return {
    async send(message) {
      const data = await post('send', [message]);
      const ticket = readResult(Array.isArray(data) && data.length === 1 ? data[0] : undefined);
      if (ticket.status === 'error') return ticket;
      if (ticket.id) return { status: 'ok', id: ticket.id };
      throw new PushRequestError('ExpoInvalidResponse', true);
    },
    async receipt(id) {
      const data = await post('getReceipts', { ids: [id] });
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new PushRequestError('ExpoInvalidResponse', true);
      }
      if (!Object.hasOwn(data, id)) return undefined;
      const receipt = readResult((data as Record<string, unknown>)[id]);
      return receipt.status === 'error' ? receipt : { status: 'ok' };
    },
  };
}

export function configurePushProvider() {
  const mode = process.env.LF_PUSH_MODE || 'disabled';
  if (mode === 'disabled') return undefined;
  if (mode !== 'expo') throw new Error('Invalid LF_PUSH_MODE');
  return expoPushProvider(process.env.LF_EXPO_ACCESS_TOKEN || undefined);
}
