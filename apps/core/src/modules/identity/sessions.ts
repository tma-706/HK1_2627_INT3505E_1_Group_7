import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from '../../shared/transaction.js';
import { hashPassword, passwordMatches, tokenDigest } from './credentials.js';
import { canUseSession, isVerificationToken, type AccountRow, type LoginAccount, type LoginWindow } from './policy.js';

const loginWindowMs = 15 * 60_000;
const sessionLifetimeMs = 8 * 60 * 60_000;
type StoredSession = { expires_at: Date; revoked_at: Date | null };
type ProfileAccount = LoginAccount & { email_normalized: string; has_password: boolean };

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

export function createSessions(db: Pool, now: () => Date) {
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
