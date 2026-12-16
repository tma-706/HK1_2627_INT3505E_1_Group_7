import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../../shared/transaction.js';
import {
  emailCode, emailCodeDigest, emailCodeRateKey, encryptToken,
  tokenDigest, type EmailPurpose,
} from './credentials.js';
import { canUseSession, verificationMinutes, passwordResetMinutes, type LoginAccount, type LoginWindow } from './policy.js';

const otpWindowMs = 15 * 60_000;
const maxOtpFailures = 5;
export type VerificationRow = { account_id: string; expires_at: Date; consumed_at: Date | null };
export type ResetToken = VerificationRow & { revoked_at: Date | null };
type OtpToken = ResetToken & { token_digest: Buffer; otp_digest: Buffer };

export function resetTokenClosed(reset: ResetToken, at: Date) {
  return Boolean(reset.consumed_at || reset.revoked_at || +reset.expires_at <= +at);
}

export function createEmailCodes(db: Pool, outboxKey: Buffer, now: () => Date) {
  async function enqueueEmail(client: PoolClient, accountId: string, issuedAt: Date, reset = false) {
    const eventId = randomUUID();
    const expiresAt = new Date(+issuedAt + (reset ? passwordResetMinutes : verificationMinutes) * 60_000);
    const tokens = reset ? 'identity_password_reset_tokens' : 'identity_verification_tokens';
    const jobs = reset ? 'identity_password_reset_jobs' : 'identity_email_jobs';
    const purpose = reset ? 'passwordReset' : 'verification';
    const previous = (await client.query<{ otp_digest: Buffer }>(`SELECT otp_digest
      FROM public.${tokens} WHERE account_id = $1 AND otp_digest IS NOT NULL`, [accountId])).rows[0];
    let token: string;
    let otpDigest: Buffer;
    do {
      token = randomBytes(32).toString('base64url');
      otpDigest = emailCodeDigest(outboxKey, purpose, accountId, emailCode(token, outboxKey));
    } while (previous?.otp_digest.equals(otpDigest));
    const digest = tokenDigest(token);
    if (previous) await client.query(`UPDATE public.${tokens} SET otp_digest = NULL
      WHERE account_id = $1 AND otp_digest IS NOT NULL`, [accountId]);
    await client.query(`INSERT INTO public.${tokens}
      (token_digest, account_id, issued_at, expires_at, otp_digest) VALUES ($1, $2, $3, $4, $5)`,
    [digest, accountId, issuedAt, expiresAt, otpDigest]);
    await client.query(`INSERT INTO public.${jobs}
      (event_id, token_digest, encrypted_token, next_attempt_at) VALUES ($1, $2, $3, $4)`,
    [eventId, digest, encryptToken(token, outboxKey, eventId), issuedAt]);
  }

  async function useEmailCode<T>(email: string, code: string, purpose: EmailPurpose,
    complete: (client: PoolClient, account: LoginAccount, candidate: OtpToken, at: Date) => Promise<T | 'invalid'>,
  ) {
    const emailDigest = emailCodeRateKey(outboxKey, email);
    return transaction(db, async client => {
      const window = (await client.query<LoginWindow>(`INSERT INTO public.identity_email_otp_windows
        (purpose, email_digest, discard_after) VALUES ($1, $2, $3)
        ON CONFLICT (purpose, email_digest) DO UPDATE SET email_digest = EXCLUDED.email_digest
        RETURNING failures, locked_until`, [purpose, emailDigest, new Date(+now() + otpWindowMs)])).rows[0];
      const at = now();
      if (window.locked_until && +window.locked_until > +at) {
        return { retryAfter: Math.ceil((+window.locked_until - +at) / 1000) } as const;
      }
      const reset = purpose === 'passwordReset';
      const account = (await client.query<LoginAccount>(`SELECT account_id, verified_at, moderation_until
        FROM public.identity_accounts WHERE email_normalized = $1 AND password_hash IS NOT NULL FOR UPDATE`, [email])).rows[0];
      const table = reset ? 'identity_password_reset_tokens' : 'identity_verification_tokens';
      const candidate = account && (await client.query<OtpToken>(`SELECT token_digest, otp_digest,
        expires_at, consumed_at, ${reset ? 'revoked_at' : 'NULL AS revoked_at'}
        FROM public.${table} WHERE account_id = $1 AND otp_digest IS NOT NULL`, [account.account_id])).rows[0];
      const checkedAt = now();
      if (account && candidate && !resetTokenClosed(candidate, checkedAt)
        && (reset ? canUseSession(account, checkedAt) : !account.verified_at)
        && timingSafeEqual(emailCodeDigest(outboxKey, purpose, account.account_id, code), candidate.otp_digest)) {
        const result = await complete(client, account, candidate, checkedAt);
        if (result === 'invalid') return result;
        await client.query('DELETE FROM public.identity_email_otp_windows WHERE purpose = $1 AND email_digest = $2',
          [purpose, emailDigest]);
        return result;
      }
      const failures = window.failures.filter(failure => +failure > +checkedAt - otpWindowMs);
      failures.push(checkedAt);
      const locked = failures.length >= maxOtpFailures;
      const discardAfter = new Date(+checkedAt + otpWindowMs);
      await client.query(`UPDATE public.identity_email_otp_windows SET failures = $3, locked_until = $4, discard_after = $5
        WHERE purpose = $1 AND email_digest = $2`,
      [purpose, emailDigest, locked ? [] : failures, locked ? discardAfter : null, discardAfter]);
      return locked ? { retryAfter: otpWindowMs / 1000 } as const : 'invalid';
    });
  }

  return { enqueueEmail, useEmailCode };
}
