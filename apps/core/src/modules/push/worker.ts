import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { PushRequestError, type PushProvider } from './expo.js';
import type { PushEventType } from './outbox.js';

const maxSendAttempts = 5;
const maxReceiptAttempts = 8;
const receiptDelay = 15 * 60;
const eligibleDevice = `
  JOIN public.identity_sessions s ON s.token_digest = d.session_digest
  JOIN public.identity_accounts a ON a.account_id = d.account_id
  WHERE d.disabled_at IS NULL AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    AND a.verified_at IS NOT NULL AND (a.moderation_until IS NULL OR a.moderation_until <= clock_timestamp())`;

type Job = {
  event_id: string;
  recipient_id: string;
  binding_id: string;
  state: 'pending' | 'receipt';
  lease_id: string;
  send_attempts: number;
  receipt_attempts: number;
  ticket_id: string | null;
  event_type: PushEventType;
};
type Outcome = {
  state: 'pending' | 'receipt' | 'delivered' | 'dead' | 'skipped';
  code?: string;
  ticket?: string;
  delay?: number;
  resetReceiptAttempts?: boolean;
};

async function expandEvent(db: Pool) {
  await db.query(`WITH due AS (
    SELECT event_id, recipient_id FROM public.push_events WHERE expanded_at IS NULL
    ORDER BY created_at, event_id, recipient_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ), expanded AS (
    UPDATE public.push_events e SET expanded_at = now() FROM due
    WHERE e.event_id = due.event_id AND e.recipient_id = due.recipient_id
    RETURNING e.event_id, e.recipient_id
  )
  INSERT INTO public.push_deliveries (event_id, recipient_id, binding_id)
  SELECT e.event_id, e.recipient_id, d.binding_id
  FROM expanded e JOIN public.push_devices d ON d.account_id = e.recipient_id
  ${eligibleDevice}
  ON CONFLICT DO NOTHING`);
}

function keys(job: Job) {
  return [job.event_id, job.recipient_id, job.binding_id, job.lease_id] as const;
}

const ownedLease = 'event_id = $1 AND recipient_id = $2 AND binding_id = $3 AND lease_id = $4';

async function settle(db: PoolClient | Pool, job: Job, outcome: Outcome) {
  await db.query(`UPDATE public.push_deliveries
    SET state = $5, failure_code = $6, ticket_id = $7, next_attempt_at = now() + $8 * interval '1 second',
      receipt_attempts = CASE WHEN $9 THEN 0 ELSE receipt_attempts END, lease_id = NULL, lease_until = NULL
    WHERE ${ownedLease}`,
  [...keys(job), outcome.state, outcome.code ?? null, outcome.ticket ?? null, outcome.delay ?? 0,
    outcome.resetReceiptAttempts ?? false]);
}

function sendFailure(job: Job, code: string, retryable: boolean): Outcome {
  return retryable && job.send_attempts < maxSendAttempts
    ? { state: 'pending', code, delay: 15 * 2 ** (job.send_attempts - 1) }
    : { state: 'dead', code };
}

function receiptFailure(job: Job, code: string, retryable: boolean): Outcome {
  return retryable && job.receipt_attempts < maxReceiptAttempts
    ? { state: 'receipt', code, ticket: job.ticket_id!, delay: Math.min(3600, 60 * 2 ** (job.receipt_attempts - 1)) }
    : { state: 'dead', code };
}

function requestFailure(error: unknown) {
  return error instanceof PushRequestError ? error : new PushRequestError('ExpoUnavailable', true);
}

const notificationBodies: Record<PushEventType, string> = {
  developmentTest: 'Thông báo thử từ Campus Lost & Found.',
  newClaim: 'Bạn có một yêu cầu nhận đồ mới.',
  claimApproved: 'Yêu cầu nhận đồ của bạn đã được chấp nhận. Bạn có thể trò chuyện với người nhặt.',
  claimDecision: 'Yêu cầu nhận đồ của bạn đã có kết quả.',
  newFinderResponse: 'Bạn có một phản hồi mới cho bài báo mất.',
  finderResponseAccepted: 'Phản hồi của bạn đã được chấp nhận. Bạn có thể trò chuyện với người báo mất.',
  finderResponseDecision: 'Phản hồi cho bài báo mất của bạn đã có kết quả.',
  newMessage: 'Bạn có tin nhắn mới.',
  returnReminder: 'Bạn có một yêu cầu trao trả đang chờ xác nhận.',
  returnActivity: 'Bạn có cập nhật về cuộc trao trả.',
};

const returnPushCopy: Record<string, string> = {
  returnSelected: 'Bạn đã được chọn để trao đổi.',
  returnCompleted: 'Cuộc trao trả đã hoàn tất.',
  returnExpired: 'Cuộc trao trả đã hết hạn.',
  returnCancelledByOwner: 'Người mất đã hủy cuộc trao trả.',
  returnCancelledByFinder: 'Người nhặt đã hủy cuộc trao trả.',
  itemHeld: 'Mục của bạn đang chờ kết quả trao trả.',
  itemReturned: 'Mục của bạn hết hiệu lực vì món đồ đã được trao trả.',
  itemReturnExpired: 'Mục của bạn đã hết thời gian chờ trao trả.',
  itemReviewResumed: 'Mục của bạn đã trở về Chờ duyệt.',
  itemClosed: 'Bài đã đóng.',
};

type ReturnPushTarget = { event: string; target: string; postId: string; resourceId: string; recipientRole: string | null };

function returnPushBody(activity: ReturnPushTarget) {
  const action = activity.recipientRole === 'finder' ? 'đã trả đồ' : 'đã nhận đồ';
  if (activity.event === 'returnInvitation') return `Đối tác đã xác nhận. Hãy xác nhận bạn ${action}.`;
  if (activity.event === 'returnReminder24' || activity.event === 'returnReminder12') {
    const hours = activity.event === 'returnReminder24' ? 24 : 12;
    return `Còn ${hours} giờ để xác nhận bạn ${action}.`;
  }
  return returnPushCopy[activity.event] ?? notificationBodies.returnActivity;
}

export function createPushWorker(db: Pool, provider: PushProvider) {
  async function processSend(client: PoolClient, job: Job): Promise<Outcome> {
    const device = (await client.query<{ expo_token: string }>(`
      SELECT d.expo_token FROM public.push_devices d ${eligibleDevice}
      AND d.binding_id = $1 AND d.account_id = $2 FOR UPDATE OF d`,
    [job.binding_id, job.recipient_id])).rows[0];
    if (!device) return { state: 'skipped', code: 'DeviceUnlinked' };

    if (job.event_type === 'returnReminder') return { state: 'skipped', code: 'LegacyReturnReminder' };
    const activity = job.event_type === 'returnActivity'
      ? (await client.query<ReturnPushTarget>('SELECT * FROM public.return_push_target($1, $2)',
        [job.event_id, job.recipient_id])).rows[0] : undefined;
    if (job.event_type === 'returnActivity' && !activity) return { state: 'skipped', code: 'ReturnStateChanged' };

    let ticket;
    try {
      ticket = await provider.send({
        to: device.expo_token,
        title: 'Campus Lost & Found',
        body: activity ? returnPushBody(activity) : notificationBodies[job.event_type],
        data: { type: job.event_type, ...(activity && { target: activity.target, postId: activity.postId, resourceId: activity.resourceId }) },
        channelId: 'campus-updates',
        ttl: 900,
      });
    } catch (error) {
      const failure = requestFailure(error);
      return sendFailure(job, failure.code, failure.retryable);
    }
    if (ticket.status === 'ok') {
      return { state: 'receipt', ticket: ticket.id, delay: receiptDelay, resetReceiptAttempts: true };
    }
    return sendFailure(job, ticket.code, ticket.code === 'MessageRateExceeded');
  }

  async function processReceipt(job: Job): Promise<Outcome> {
    let receipt;
    try {
      receipt = await provider.receipt(job.ticket_id!);
    } catch (error) {
      const failure = requestFailure(error);
      return receiptFailure(job, failure.code, failure.retryable);
    }
    if (!receipt) return receiptFailure(job, 'ReceiptMissing', true);
    if (receipt.status === 'ok') return { state: 'delivered' };
    return sendFailure(job, receipt.code, receipt.code === 'MessageRateExceeded');
  }

  return async function processNext() {
    await expandEvent(db);
    const job = (await db.query<Job>(`WITH due AS (
        SELECT event_id, recipient_id, binding_id FROM public.push_deliveries
        WHERE state IN ('pending', 'receipt') AND next_attempt_at <= now()
          AND (lease_until IS NULL OR lease_until <= now())
        ORDER BY next_attempt_at, event_id, recipient_id, binding_id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE public.push_deliveries d SET lease_id = $1, lease_until = now() + interval '30 seconds',
        send_attempts = d.send_attempts + (d.state = 'pending')::integer,
        receipt_attempts = d.receipt_attempts + (d.state = 'receipt')::integer
      FROM due, public.push_events e
      WHERE d.event_id = due.event_id AND d.recipient_id = due.recipient_id AND d.binding_id = due.binding_id
        AND e.event_id = d.event_id AND e.recipient_id = d.recipient_id
      RETURNING d.*, e.event_type`, [randomUUID()])).rows[0];
    if (!job) return 'idle';
    const client = await db.connect();
    let discard = false;
    try {
      await client.query('BEGIN');
      const lease = await client.query(`SELECT 1 FROM public.push_deliveries
        WHERE ${ownedLease} AND lease_until > clock_timestamp() FOR UPDATE`, [...keys(job)]);
      if (!lease.rowCount) {
        await client.query('ROLLBACK');
        return 'push lease expired';
      }
      let outcome: Outcome;
      if (job.send_attempts > maxSendAttempts || job.receipt_attempts > maxReceiptAttempts) {
        outcome = { state: 'dead', code: 'AttemptsExhausted' };
      } else {
        outcome = job.state === 'pending' ? await processSend(client, job) : await processReceipt(job);
      }
      if (outcome.code === 'DeviceNotRegistered') {
        await client.query(`UPDATE public.push_devices SET disabled_at = now()
          WHERE binding_id = $1 AND account_id = $2 AND disabled_at IS NULL`, [job.binding_id, job.recipient_id]);
      }
      await settle(client, job, outcome);
      await client.query('COMMIT');
      return 'push ' + outcome.state;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
      throw error;
    } finally {
      client.release(discard);
    }
  };
}
