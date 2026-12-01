import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import sharp from 'sharp';
import { formats, sourceKey, type AvatarStorage } from './media.js';

type Lease = { lease_id: string; attempts: number };
type AvatarJob = Lease & {
  upload_id: string; content_type: keyof typeof formats; size_bytes: number; sha256: string; source_version: string;
};
type MailJob = Lease & { event_id: string };

export function createAvatarWorker(db: Pool, storage: AvatarStorage) {
  return async () => {
    const lease = randomUUID();
    const { rows: [job] } = await db.query<AvatarJob>(`
      WITH due AS (
        SELECT upload_id, attempts FROM public.profile_uploads WHERE status = 'processing'
          AND next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())
        ORDER BY next_attempt_at, upload_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE public.profile_uploads u SET lease_id = $1, lease_until = now() + interval '30 seconds',
        attempts = LEAST(due.attempts + 1, 4)
      FROM due WHERE u.upload_id = due.upload_id
      RETURNING u.upload_id, u.content_type, u.size_bytes, u.sha256, u.source_version, due.attempts, u.lease_id`, [lease]);
    if (!job) return 'idle';
    const key = `renditions/avatar/${job.upload_id}/${job.lease_id}.webp`;
    const finish = async (status: string, failure: string | null, rendition: string | null) => {
      const result = await db.query(`UPDATE public.profile_uploads SET status = $3, failure_code = $4, rendition_key = $5,
        lease_id = NULL, lease_until = NULL, updated_at = now()
        WHERE upload_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
      [job.upload_id, lease, status, failure, rendition]);
      if (result.rowCount === 1) return status;
      if (rendition) await storage.removeVersions(rendition, true);
      return 'lease_lost';
    };
    if (job.attempts >= 4) return finish('failed', 'PROCESSING_UNAVAILABLE', null);
    try {
      const bytes = await storage.readSource({ object_key: sourceKey(job.upload_id), ...job }, job.source_version);
      if (!bytes) return finish('rejected', 'CHECKSUM_MISMATCH', null);
      let webp: Buffer;
      try {
        const decoder = sharp(bytes, { failOn: 'warning', limitInputPixels: 40_000_000 });
        const meta = await decoder.metadata();
        if (meta.format !== formats[job.content_type]) throw new Error('Image format mismatch');
        webp = await decoder.rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
      } catch {
        return finish('rejected', 'INVALID_IMAGE', null);
      }
      await storage.writeAvatar(key, webp);
      return finish('ready', null, key);
    } catch {
      if (job.attempts >= 3) return finish('failed', 'PROCESSING_UNAVAILABLE', null);
      const result = await db.query(`UPDATE public.profile_uploads SET lease_id = NULL, lease_until = NULL,
        next_attempt_at = now() + $3 * interval '1 second'
        WHERE upload_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
      [job.upload_id, lease, 2 ** job.attempts]);
      return result.rowCount === 1 ? 'retry' : 'lease_lost';
    }
  };
}

export function createAvatarCleanup(db: Pool, storage: AvatarStorage, hours: number) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('Invalid local avatar retention');
  return async () => {
    const client = await db.connect();
    let removed: string | undefined;
    try {
      await client.query('BEGIN');
      const { rows: [candidate] } = await client.query<{ upload_id: string; rendition_key: string | null }>(`
        SELECT upload_id, rendition_key FROM public.profile_uploads p
        WHERE cleaned_at IS NULL AND status <> 'processing' AND confirmation_expires_at <= now()
          AND updated_at <= now() - $1 * interval '1 hour'
          AND NOT EXISTS (SELECT 1 FROM public.attached_avatar_renditions a WHERE a.rendition_key = p.rendition_key)
        ORDER BY updated_at, upload_id LIMIT 1 FOR UPDATE SKIP LOCKED`, [hours]);
      if (candidate) {
        const attached = candidate.rendition_key && (await client.query(
          'SELECT 1 FROM public.attached_avatar_renditions WHERE rendition_key = $1', [candidate.rendition_key])).rowCount;
        if (!attached) {
          await client.query(`UPDATE public.profile_uploads SET status = CASE
            WHEN status IN ('pendingUpload', 'ready') THEN 'expired' ELSE status END
            WHERE upload_id = $1`, [candidate.upload_id]);
          removed = candidate.upload_id;
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (!removed) return 'idle';
    await storage.removeVersions(sourceKey(removed), true);
    await storage.removeVersions(`renditions/avatar/${removed}/`, false);
    await db.query('UPDATE public.profile_uploads SET cleaned_at = now() WHERE upload_id = $1', [removed]);
    return 'expired';
  };
}
export function createPasswordChangeMailer(db: Pool, mailUrl: URL) {
  return async () => {
    await db.query(`WITH stale AS (
      SELECT event_id FROM public.password_change_mail_jobs WHERE state = 'SENDING'
        AND lease_until <= now() AND attempts >= 4 LIMIT 100 FOR UPDATE SKIP LOCKED
    ) UPDATE public.password_change_mail_jobs j SET state = 'DEAD', lease_id = NULL, lease_until = NULL
      FROM stale WHERE j.event_id = stale.event_id`);
    const { rows: [job] } = await db.query<MailJob>(`
      WITH due AS (
        SELECT event_id FROM public.password_change_mail_jobs
          WHERE attempts < 4 AND ((state = 'PENDING' AND next_attempt_at <= now())
            OR (state = 'SENDING' AND lease_until <= now()))
          ORDER BY next_attempt_at, event_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE public.password_change_mail_jobs j SET state = 'SENDING', lease_id = $1,
        lease_until = now() + interval '30 seconds', attempts = attempts + 1
      FROM due WHERE j.event_id = due.event_id RETURNING j.event_id, j.lease_id, j.attempts`, [randomUUID()]);
    if (!job) return 'idle';
    const { rows: [account] } = await db.query<{ email_normalized: string }>(
      `SELECT a.email_normalized FROM public.password_change_mail_jobs j
       JOIN public.identity_accounts a ON a.account_id = j.account_id
       WHERE j.event_id = $1 AND j.lease_id = $2 AND j.lease_until > clock_timestamp()`, [job.event_id, job.lease_id]);
    if (!account) return 'lease_lost';
    let state = 'SENT';
    try {
      const response = await fetch(new URL('/api/v1/send', mailUrl), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          From: { Email: 'no-reply@campus-lost-found.test', Name: 'Campus Lost & Found' },
          To: [{ Email: account.email_normalized }], Subject: 'Mật khẩu của bạn đã được đổi',
          Text: 'Mật khẩu tài khoản Campus Lost & Found của bạn đã được đổi. Các phiên đăng nhập khác đã kết thúc.',
          Headers: { 'Message-ID': `<${job.event_id}@campus-lost-found.test>` },
        }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Notification could not be delivered');
    } catch {
      state = job.attempts >= 4 ? 'DEAD' : 'PENDING';
    }
    const result = await db.query(`UPDATE public.password_change_mail_jobs SET state = $3, lease_id = NULL,
      lease_until = NULL, next_attempt_at = now() + $4 * interval '1 second'
      WHERE event_id = $1 AND lease_id = $2 AND lease_until > clock_timestamp()`,
    [job.event_id, job.lease_id, state, 5 * 2 ** (job.attempts - 1)]);
    return result.rowCount === 1 ? state : 'lease_lost';
  };
}
