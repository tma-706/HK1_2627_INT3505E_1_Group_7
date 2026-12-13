import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  emailCode, emailCodeDigest, emailCodeRateKey, encryptToken, hashPassword, passwordMatches,
  tokenDigest, type EmailPurpose,
} from './credentials.js';

export const verificationMinutes = 15;
export const passwordResetMinutes = 30;
const resendWindowMs = 15 * 60_000;
const maxResends = 3;
const loginWindowMs = 15 * 60_000;
const otpWindowMs = 15 * 60_000;
const maxOtpFailures = 5;
const sessionLifetimeMs = 8 * 60 * 60_000;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const localPart = /^[a-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/i;
const domainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  const parts = email.split('@');
  if (email.length > 254 || parts.length !== 2) return null;
  const [local, domain] = parts;
  if (local.length > 64 || !localPart.test(local) || !domain.split('.').every(label => domainLabel.test(label))) {
    return null;
  }
  return email;
}

export function isRegistrationPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const length = [...value].length;
  return length >= 15 && length <= 128;
}

export function isVerificationToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
}

export async function transaction<T>(db: Pool, operation: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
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
}

function receipt(requestId: string, receivedAt: Date) {
  return { requestId, receivedAt: receivedAt.toISOString(), status: 'received' as const };
}

async function writeReceipt(client: PoolClient, now: Date) {
  const requestId = randomUUID();
  await client.query('INSERT INTO public.identity_email_receipts VALUES ($1, $2)', [requestId, now]);
  return receipt(requestId, now);
}

type AccountRow = { account_id: string; verified_at: Date | null };
type VerificationRow = { account_id: string; expires_at: Date; consumed_at: Date | null };
type ResetToken = VerificationRow & { revoked_at: Date | null };
type ResetTarget = ResetToken & Pick<LoginAccount, 'verified_at' | 'moderation_until'>;
type OtpToken = ResetToken & { token_digest: Buffer; otp_digest: Buffer };
type ResetWindow = { first_at: Date | null; resent_at: Date[] };
type LoginWindow = { failures: Date[]; locked_until: Date | null };
type LoginAccount = AccountRow & { moderation_until: Date | number | null };
type StoredSession = { expires_at: Date; revoked_at: Date | null };
type ProfileAccount = LoginAccount & { email_normalized: string; has_password: boolean };

export function canUseSession(account: Pick<LoginAccount, 'verified_at' | 'moderation_until'>, at: Date) {
  return Boolean(account.verified_at) && (account.moderation_until === null || +account.moderation_until <= +at);
}

function resetTokenClosed(reset: ResetToken, at: Date) {
  return Boolean(reset.consumed_at || reset.revoked_at || +reset.expires_at <= +at);
}

async function completeVerification(client: PoolClient, accountId: string, digest: Buffer, at: Date) {
  await client.query('UPDATE public.identity_verification_tokens SET consumed_at = $2 WHERE token_digest = $1',
    [digest, at]);
  await client.query('UPDATE public.identity_accounts SET verified_at = $2 WHERE account_id = $1', [accountId, at]);
}

async function completePasswordReset(client: PoolClient, accountId: string, digest: Buffer, hash: string, at: Date) {
  await client.query('UPDATE public.identity_accounts SET password_hash = $2 WHERE account_id = $1', [accountId, hash]);
  await client.query('UPDATE public.identity_password_reset_tokens SET consumed_at = $2 WHERE token_digest = $1',
    [digest, at]);
  await client.query(`UPDATE public.identity_password_reset_tokens SET revoked_at = $2
    WHERE account_id = $1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > $2`, [accountId, at]);
  await client.query(`UPDATE public.identity_sessions SET revoked_at = $2
    WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > $2`, [accountId, at]);
}

function sessionView(account: LoginAccount, expiresAt: Date) {
  return { accountId: account.account_id, role: 'member' as const, expiresAt: expiresAt.toISOString() };
}

export async function issueSession(client: PoolClient, account: LoginAccount, at: Date, google = false) {
  const accessToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(+at + sessionLifetimeMs);
  await client.query(google ? `INSERT INTO public.identity_sessions (token_digest, account_id, issued_at, expires_at, auth_method)
    VALUES ($1, $2, $3, $4, 'google')` : `INSERT INTO public.identity_sessions (token_digest, account_id, issued_at, expires_at)
          VALUES ($1, $2, $3, $4)`, [tokenDigest(accessToken), account.account_id, at, expiresAt]);
  return { ...sessionView(account, expiresAt), accessToken, tokenType: 'Bearer' as const };
}

export function createIdentityService(db: Pool, outboxKey: Buffer, now = () => new Date()) {
  async function withSession<T>(
    token: string | undefined, write: boolean,
    operation: (client: PoolClient, account: ProfileAccount, session: StoredSession, at: Date) => Promise<T>,
  ) {
    if (!isVerificationToken(token)) return { status: 'invalidSession' } as const;
    const digest = tokenDigest(token);
    return transaction(db, async client => {
      const owner = (await client.query<Pick<AccountRow, 'account_id'>>(
        'SELECT account_id FROM public.identity_sessions WHERE token_digest = $1', [digest])).rows[0];
      if (!owner) return { status: 'invalidSession' } as const;
      const account = (await client.query<ProfileAccount>(`
        SELECT account_id, verified_at, moderation_until, email_normalized, password_hash IS NOT NULL AS has_password
        FROM public.identity_accounts WHERE account_id = $1 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
      [owner.account_id])).rows[0];
      const session = (await client.query<StoredSession>(`
        SELECT expires_at, revoked_at FROM public.identity_sessions
        WHERE token_digest = $1 AND account_id = $2 FOR SHARE`, [digest, owner.account_id])).rows[0];
      const at = now();
      if (!account || !session || session.revoked_at || +session.expires_at <= +at) {
        return { status: 'invalidSession' } as const;
      }
      if (!canUseSession(account, at)) return { status: 'forbidden' } as const;
      return { status: 'allowed', value: await operation(client, account, session, at) } as const;
    });
  }

  async function currentSession(token: string, revoke: boolean) {
    return transaction(db, async client => {
      const digest = tokenDigest(token);
      const owner = (await client.query<{ account_id: string }>(`
        SELECT account_id FROM public.identity_sessions WHERE token_digest = $1`, [digest])).rows[0];
      if (!owner) return { status: 'invalidSession' } as const;
      const account = (await client.query<LoginAccount>(`
        SELECT account_id, verified_at, moderation_until FROM public.identity_accounts
        WHERE account_id = $1 FOR SHARE`, [owner.account_id])).rows[0];
      const session = (await client.query<StoredSession>(`
        SELECT expires_at, revoked_at FROM public.identity_sessions
        WHERE token_digest = $1 AND account_id = $2 FOR UPDATE`, [digest, owner.account_id])).rows[0];
      const at = now();
      if (!account || !session || +session.expires_at <= +at || (!revoke && session.revoked_at)) {
        return { status: 'invalidSession' } as const;
      }
      if (!canUseSession(account, at)) return { status: 'forbidden' } as const;
      if (!revoke) return { status: 'current', session: sessionView(account, session.expires_at) } as const;
      if (!session.revoked_at) {
        await client.query('UPDATE public.identity_sessions SET revoked_at = $2 WHERE token_digest = $1', [digest, at]);
      }
      return { status: 'revoked' } as const;
    });
  }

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

  async function checkCurrentPassword(client: PoolClient, id: string, session: StoredSession, at: Date, current: string) {
    const window = (await client.query<LoginWindow>(`
      SELECT failures, locked_until FROM public.password_change_windows WHERE account_id = $1`, [id])).rows[0];
    if (window?.locked_until && +window.locked_until > +at) {
      return { kind: 'locked', retryAfter: Math.ceil((+window.locked_until - +at) / 1000) } as const;
    }
    const { password_hash: hash } = (await client.query<{ password_hash: string | null }>(
      'SELECT password_hash FROM public.identity_accounts WHERE account_id = $1', [id])).rows[0];
    const matches = await passwordMatches(current, hash ?? undefined);
    const checkedAt = now();
    if (+session.expires_at <= +checkedAt) return { kind: 'invalidSession' } as const;
    if (!matches) {
      const failures = (window?.failures ?? []).filter(entry => +entry > +checkedAt - loginWindowMs);
      failures.push(checkedAt);
      const locked = failures.length >= 5;
      await client.query(`INSERT INTO public.password_change_windows (account_id, failures, locked_until)
        VALUES ($1, $2, $3) ON CONFLICT (account_id) DO UPDATE
        SET failures = EXCLUDED.failures, locked_until = EXCLUDED.locked_until`,
      [id, locked ? [] : failures, locked ? new Date(+checkedAt + loginWindowMs) : null]);
      return locked ? { kind: 'locked', retryAfter: loginWindowMs / 1000 } as const
        : { kind: 'wrongPassword' } as const;
    }
    return { kind: 'matches' } as const;
  }

  return {
    withSession,

    verifyCode: (email: string, code: string) => useEmailCode(email, code, 'verification', async (client, account, candidate, at) => {
      await completeVerification(client, account.account_id, candidate.token_digest, at);
      return 'completed' as const;
    }),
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

    async changePassword(token: string | undefined, current: string, next: string) {
      return withSession(token, true, async (client, account, session, at) => {
        const id = account.account_id;
        const check = await checkCurrentPassword(client, id, session, at, current);
        if (check.kind !== 'matches') return check;
        if (current.normalize('NFC') === next.normalize('NFC')) return { kind: 'samePassword' } as const;
        const nextHash = await hashPassword(next);
        const changedAt = now();
        if (+session.expires_at <= +changedAt) return { kind: 'invalidSession' } as const;
        await client.query('UPDATE public.identity_accounts SET password_hash = $2 WHERE account_id = $1', [id, nextHash]);
        await client.query(`UPDATE public.identity_sessions SET revoked_at = $2
          WHERE account_id = $1 AND token_digest <> $3 AND revoked_at IS NULL AND expires_at > $2`,
        [id, changedAt, tokenDigest(token!)]);
        await client.query('DELETE FROM public.password_change_windows WHERE account_id = $1', [id]);
        const eventId = randomUUID();
        await client.query(`INSERT INTO public.profile_audit (event_id, actor_id, action, target_id, occurred_at)
          VALUES ($1, $2, 'password_changed', $2, $3)`, [eventId, id, changedAt]);
        await client.query(`INSERT INTO public.password_change_mail_jobs (event_id, account_id, next_attempt_at)
          VALUES ($1, $2, $3)`, [eventId, id, changedAt]);
        return { kind: 'changed' } as const;
      });
    },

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

    async createPasswordSession(email: string, password: string) {
      const snapshot = (await db.query<{ password_hash: string | null; locked_until: Date | null }>(`
        SELECT (SELECT password_hash FROM public.identity_accounts WHERE email_normalized = $1 AND password_hash IS NOT NULL) AS password_hash,
               (SELECT locked_until FROM public.identity_login_windows WHERE email_normalized = $1) AS locked_until`,
      [email])).rows[0];
      const submittedAt = now();
      if (snapshot.locked_until && +snapshot.locked_until > +submittedAt) {
        return { status: 'locked', retryAfter: Math.ceil((+snapshot.locked_until - +submittedAt) / 1000) } as const;
      }
      const checkedHash = snapshot.password_hash ?? undefined;
      const snapshotMatches = await passwordMatches(password, checkedHash);

      return transaction(db, async client => {
        const window = (await client.query<LoginWindow>(`
          INSERT INTO public.identity_login_windows (email_normalized, discard_after) VALUES ($1, $2)
          ON CONFLICT (email_normalized) DO UPDATE SET email_normalized = EXCLUDED.email_normalized
          RETURNING failures, locked_until`, [email, new Date(+now() + loginWindowMs)])).rows[0];
        const checkedAt = now();
        if (window.locked_until && +window.locked_until > +checkedAt) {
          return { status: 'locked', retryAfter: Math.ceil((+window.locked_until - +checkedAt) / 1000) } as const;
        }

        const account = (await client.query<LoginAccount & { password_hash: string | null }>(`
          SELECT account_id, verified_at, moderation_until, password_hash
          FROM public.identity_accounts WHERE email_normalized = $1 AND password_hash IS NOT NULL FOR SHARE`, [email])).rows[0];
        // A reset may have committed while scrypt was running. The account lock stabilizes the current hash.
        const matches = account?.password_hash === checkedHash
          ? snapshotMatches : await passwordMatches(password, account?.password_hash ?? undefined);
        const at = now();
        if (!matches || !account) {
          const failures = window.failures.filter(time => +time > +at - loginWindowMs);
          failures.push(at);
          const locked = failures.length >= 5;
          const discardAfter = new Date(+at + loginWindowMs);
          await client.query(`UPDATE public.identity_login_windows
            SET failures = $2, locked_until = $3, discard_after = $4 WHERE email_normalized = $1`,
          [email, locked ? [] : failures, locked ? discardAfter : null, discardAfter]);
          return locked ? { status: 'locked', retryAfter: loginWindowMs / 1000 } as const
            : { status: 'invalidCredentials' } as const;
        }
        if (account.moderation_until && +account.moderation_until > +at) return { status: 'forbidden' } as const;
        if (!account.verified_at) return { status: 'emailVerificationRequired' } as const;

        await client.query(`UPDATE public.identity_login_windows
          SET failures = '{}', locked_until = NULL, discard_after = $2 WHERE email_normalized = $1`,
        [email, new Date(+at + loginWindowMs)]);
        return { status: 'created', session: await issueSession(client, account, at) } as const;
      });
    },

    getCurrentSession(token: string) {
      return currentSession(token, false);
    },

    revokeCurrentSession(token: string) {
      return currentSession(token, true);
    },

    async prunePasswordSessions() {
      const at = now();
      await db.query(`DELETE FROM public.identity_sessions WHERE token_digest IN (
        SELECT token_digest FROM public.identity_sessions WHERE expires_at <= $1
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [at]);
      await db.query(`DELETE FROM public.identity_login_windows WHERE email_normalized IN (
        SELECT email_normalized FROM public.identity_login_windows WHERE discard_after <= $1
        ORDER BY discard_after LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [at]);
      await db.query(`DELETE FROM public.identity_password_reset_windows WHERE email_normalized IN (
        SELECT email_normalized FROM public.identity_password_reset_windows WHERE discard_after <= $1
        ORDER BY discard_after LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [at]);
      await db.query(`DELETE FROM public.identity_email_otp_windows WHERE (purpose, email_digest) IN (
        SELECT purpose, email_digest FROM public.identity_email_otp_windows WHERE discard_after <= $1
        ORDER BY discard_after LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [at]);
    },
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;
