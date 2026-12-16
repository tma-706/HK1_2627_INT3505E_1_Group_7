import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../../shared/transaction.js';
import { hashPassword, tokenDigest } from './credentials.js';
import { resetTokenClosed, type createEmailCodes, type ResetToken } from './email-codes.js';
import { canUseSession, resendWindowMs, maxResends, type LoginAccount } from './policy.js';
import { writeReceipt } from './email-receipts.js';

type ResetTarget = ResetToken & Pick<LoginAccount, 'verified_at' | 'moderation_until'>;
type ResetWindow = { first_at: Date | null; resent_at: Date[] };

async function completePasswordReset(client: PoolClient, accountId: string, digest: Buffer, hash: string, at: Date) {
  await client.query('UPDATE public.identity_accounts SET password_hash = $2 WHERE account_id = $1', [accountId, hash]);
  await client.query('UPDATE public.identity_password_reset_tokens SET consumed_at = $2 WHERE token_digest = $1',
    [digest, at]);
  await client.query(`UPDATE public.identity_password_reset_tokens SET revoked_at = $2
    WHERE account_id = $1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > $2`, [accountId, at]);
  await client.query(`UPDATE public.identity_sessions SET revoked_at = $2
    WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > $2`, [accountId, at]);
}

export function createPasswordReset(db: Pool, now: () => Date, { enqueueEmail, useEmailCode }: ReturnType<typeof createEmailCodes>) {
  return {
    resetWithCode: (email: string, code: string, password: string) => useEmailCode(email, code, 'passwordReset', async (client, account, candidate) => {
      const hash = await hashPassword(password);
      const at = now();
      if (resetTokenClosed(candidate, at) || !canUseSession(account, at)) return 'invalid';
      await completePasswordReset(client, account.account_id, candidate.token_digest, hash, at);
      return 'completed' as const;
    }),
    confirmResetCode: (email: string, code: string) => useEmailCode(email, code, 'passwordReset', async (client, account, candidate, at) => {
      const token = randomBytes(32).toString('base64url');
      await client.query('UPDATE public.identity_password_reset_tokens SET consumed_at = $2 WHERE token_digest = $1',
        [candidate.token_digest, at]);
      await client.query(`INSERT INTO public.identity_password_reset_tokens (token_digest, account_id, issued_at, expires_at)
        VALUES ($1, $2, $3, $4)`, [tokenDigest(token), account.account_id, at, new Date(+at + 10 * 60_000)]);
      return { token };
    }),

    async requestPasswordReset(email: string) {
      return transaction(db, async client => {
        const window = (await client.query<ResetWindow>(`
          INSERT INTO public.identity_password_reset_windows (email_normalized, discard_after) VALUES ($1, $2)
          ON CONFLICT (email_normalized) DO UPDATE SET email_normalized = EXCLUDED.email_normalized
          RETURNING first_at, resent_at`, [email, new Date(+now() + resendWindowMs)])).rows[0];
        const account = (await client.query<LoginAccount>(`
          SELECT account_id, verified_at, moderation_until FROM public.identity_accounts
          WHERE email_normalized = $1 AND password_hash IS NOT NULL FOR UPDATE`, [email])).rows[0];
        const at = now();
        const cutoff = +at - resendWindowMs;
        const first = window.first_at && +window.first_at > cutoff ? window.first_at : null;
        const resends = window.resent_at.filter(time => +time > cutoff);
        if (resends.length >= maxResends) {
          const retryAfter = Math.ceil((+resends[0] - cutoff) / 1000);
          return { retryAfter } as const;
        }
        const isFirst = !first && resends.length === 0;
        await client.query(`UPDATE public.identity_password_reset_windows
          SET first_at = $2, resent_at = $3, discard_after = $4 WHERE email_normalized = $1`,
        [email, isFirst ? at : first, isFirst ? [] : [...resends, at], new Date(+at + resendWindowMs)]);
        if (account && canUseSession(account, at)) await enqueueEmail(client, account.account_id, at, true);
        return { receipt: await writeReceipt(client, at) } as const;
      });
    },

    async resetPassword(token: string, password: string) {
      const digest = tokenDigest(token);
      const owner = (await db.query<ResetTarget>(`
        SELECT t.account_id, t.expires_at, t.consumed_at, t.revoked_at, a.verified_at, a.moderation_until
        FROM public.identity_password_reset_tokens t JOIN public.identity_accounts a USING (account_id)
        WHERE t.token_digest = $1 AND a.password_hash IS NOT NULL`, [digest])).rows[0];
      if (!owner) return 'invalid';
      const submittedAt = now();
      if (resetTokenClosed(owner, submittedAt)) return 'gone';
      if (!canUseSession(owner, submittedAt)) return 'invalid';
      const hash = await hashPassword(password);

      return transaction(db, async client => {
        const account = (await client.query<LoginAccount>(`
          SELECT account_id, verified_at, moderation_until FROM public.identity_accounts
          WHERE account_id = $1 AND password_hash IS NOT NULL FOR UPDATE`, [owner.account_id])).rows[0];
        const reset = (await client.query<ResetToken>(`
          SELECT account_id, expires_at, consumed_at, revoked_at FROM public.identity_password_reset_tokens
          WHERE token_digest = $1`, [digest])).rows[0];
        const changedAt = now();
        if (!account || !reset) return 'invalid';
        if (resetTokenClosed(reset, changedAt)) return 'gone';
        if (!canUseSession(account, changedAt)) return 'invalid';
        await completePasswordReset(client, account.account_id, digest, hash, changedAt);
        return 'reset';
      });
    },

  };
}
