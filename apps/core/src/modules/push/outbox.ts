import type { PoolClient } from 'pg';

export type PushEventType = 'developmentTest' | 'newClaim' | 'claimApproved' | 'claimDecision'
  | 'newFinderResponse' | 'finderResponseAccepted' | 'finderResponseDecision' | 'newMessage' | 'returnReminder' | 'returnActivity';

export async function enqueuePush(client: Pick<PoolClient, 'query'>, event: {
  eventId: string;
  recipientId: string;
  type: PushEventType;
}) {
  await client.query(`INSERT INTO public.push_events (event_id, recipient_id, event_type)
    VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
  [event.eventId, event.recipientId, event.type]);
}
