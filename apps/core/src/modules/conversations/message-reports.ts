import { randomUUID } from 'node:crypto';
import type { SessionContext } from '../session-context.js';
import { OperationError } from '../operation-error.js';
import { bodyRecord, requiredText } from '../request-body.js';
import { getMessage } from './claim-conversations.js';

export async function reportMessage(context: SessionContext, conversationId: string, messageId: string, body: unknown) {
  await getMessage(context, conversationId, messageId);
  const { reason, note } = bodyRecord(body, ['reason', 'note']);
  if (reason !== 'spam' && reason !== 'fraud' && reason !== 'harmfulContent' && reason !== 'other') {
    throw new OperationError(400);
  }
  const comment = note === undefined ? null : requiredText(note, 'note', 1, Number.MAX_SAFE_INTEGER);
  const { rows: [receipt] } = await context.client.query<{ reportId: string; createdAt: Date }>(`
    INSERT INTO public.message_reports (report_id, message_id, reporter_account_id, reason, note, created_at)
    VALUES ($1, $2, $3, $4, $5, clock_timestamp())
    RETURNING report_id AS "reportId", created_at AS "createdAt"`,
  [randomUUID(), messageId, context.accountId, reason, comment]);
  return receipt;
}

export async function getMyReportReceipt(context: SessionContext, reportId: string) {
  if (!reportId || reportId.includes('\0')) throw new OperationError(400);
  const { rows: [receipt] } = await context.client.query(`
    SELECT report_id AS "reportId", created_at AS "createdAt" FROM public.message_reports
    WHERE report_id = $1 AND reporter_account_id = $2 AND created_at + interval '12 months' > clock_timestamp()
    UNION ALL
    SELECT report_id AS "reportId", created_at AS "createdAt" FROM public.return_dispute_reports
    WHERE report_id = $1 AND reporter_id = $2`,
  [reportId, context.accountId]);
  if (!receipt) throw new OperationError(404);
  return receipt;
}
