import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

export function receipt(requestId: string, receivedAt: Date) {
  return { requestId, receivedAt: receivedAt.toISOString(), status: 'received' as const };
}

export async function writeReceipt(client: PoolClient, now: Date) {
  const requestId = randomUUID();
  await client.query('INSERT INTO public.identity_email_receipts VALUES ($1, $2)', [requestId, now]);
  return receipt(requestId, now);
}
