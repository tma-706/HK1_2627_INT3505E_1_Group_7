import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../../shared/transaction.js';
import { receipt, writeReceipt } from './email-receipts.js';
import { uuid } from '../../shared/uuid.js';
import { hashPassword, tokenDigest } from './credentials.js';
import type { createEmailCodes, VerificationRow } from './email-codes.js';
import { resendWindowMs, maxResends, type AccountRow } from './policy.js';

async function completeVerification(client: PoolClient, accountId: string, digest: Buffer, at: Date) {
  await client.query('UPDATE public.identity_verification_tokens SET consumed_at = $2 WHERE token_digest = $1',
    [digest, at]);
  await client.query('UPDATE public.identity_accounts SET verified_at = $2 WHERE account_id = $1', [accountId, at]);
}

export function createRegistration(db: Pool, now: () => Date, { enqueueEmail, useEmailCode }: ReturnType<typeof createEmailCodes>) {
  return {
    verifyCode: (email: string, code: string) => useEmailCode(email, code, 'verification', async (client, account, candidate, at) => {
      await completeVerification(client, account.account_id, candidate.token_digest, at);
      return 'completed' as const;
    }),

    async register(email: string, password: string) {
      const hash = await hashPassword(password);
      return transaction(db, async client => {
        const result = await client.query<{ account_id: string }>(`INSERT INTO public.identity_accounts
          (account_id, email_normalized, password_hash) VALUES ($1, $2, $3)
          ON CONFLICT (email_normalized) WHERE password_hash IS NOT NULL DO NOTHING RETURNING account_id`, [randomUUID(), email, hash]);
        const acceptedAt = now();
        if (result.rows[0]) await enqueueEmail(client, result.rows[0].account_id, acceptedAt);
        return writeReceipt(client, acceptedAt);
      });
    },

    async getReceipt(requestId: string) {
      if (!uuid.test(requestId)) return null;
      const result = await db.query<{ received_at: Date }>(
        'SELECT received_at FROM public.identity_email_receipts WHERE request_id = $1', [requestId]);
      return result.rows[0] ? receipt(requestId, result.rows[0].received_at) : null;
    },

    async verify(token: string) {
      const digest = tokenDigest(token);
      return transaction(db, async client => {
        const tokenOwner = (await client.query<{ account_id: string }>(`SELECT account_id
          FROM public.identity_verification_tokens WHERE token_digest = $1`, [digest])).rows[0];
        if (!tokenOwner) return 'invalid';

        const account = (await client.query<AccountRow>(`SELECT account_id, verified_at
          FROM public.identity_accounts WHERE account_id = $1 FOR UPDATE`, [tokenOwner.account_id])).rows[0];
        const verification = (await client.query<VerificationRow>(`SELECT account_id, expires_at, consumed_at
          FROM public.identity_verification_tokens WHERE token_digest = $1`, [digest])).rows[0];
        const verifiedAt = now();
        if (!account || !verification || account.verified_at || verification.consumed_at
          || verification.expires_at.getTime() <= verifiedAt.getTime()) return 'gone';

        await completeVerification(client, account.account_id, digest, verifiedAt);
        return 'verified';
      });
    },

    async resend(email: string) {
      return transaction(db, async client => {
        await client.query(`INSERT INTO public.identity_resend_windows (email_normalized) VALUES ($1)
          ON CONFLICT (email_normalized) DO NOTHING`, [email]);
        const window = (await client.query<{ accepted_at: Date[] }>(`SELECT accepted_at
          FROM public.identity_resend_windows WHERE email_normalized = $1 FOR UPDATE`, [email])).rows[0];
        const acceptedAt = now();
        const recent = window.accepted_at.filter(time => time.getTime() > acceptedAt.getTime() - resendWindowMs);
        if (recent.length >= maxResends) {
          const retryMs = recent[0].getTime() + resendWindowMs - acceptedAt.getTime();
          return { retryAfter: Math.max(1, Math.ceil(retryMs / 1000)) } as const;
        }

        await client.query(`UPDATE public.identity_resend_windows SET accepted_at = $2
          WHERE email_normalized = $1`, [email, [...recent, acceptedAt]]);
        const account = (await client.query<AccountRow>(`SELECT account_id, verified_at
          FROM public.identity_accounts WHERE email_normalized = $1 AND password_hash IS NOT NULL FOR UPDATE`, [email])).rows[0];
        if (account && !account.verified_at) await enqueueEmail(client, account.account_id, now());
        return { receipt: await writeReceipt(client, acceptedAt) } as const;
      });
    },

  };
}
