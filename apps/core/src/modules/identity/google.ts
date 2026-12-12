import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import type { Pool, PoolClient } from 'pg';
import { tokenDigest } from './credentials.js';
import { canUseSession, issueSession, isVerificationToken, loginWindowMs, normalizeEmail, transaction,
  type IdentityService, type ProfileAccount } from './service.js';

type Purpose = 'login' | 'register' | 'link';
type Credential = { challenge: string; idToken: string };
type GoogleClaims = { sub: string; nonce: string; email?: string; email_verified?: boolean; hd?: string };
type Verified = { subject: string; nonce: Buffer; email: string | null; authoritative: boolean };
type Result<T> = { value: T } | { status: 400 | 401 | 403 | 409 | 429; code?: string; retryAfter?: number };
type Subject = { google_subject: string; email_normalized: string };
const duration = 5 * 60_000;
const newToken = () => randomBytes(32).toString('base64url');
const fail = (status: 400 | 401 | 403 | 409 | 429, code?: string, retryAfter?: number) => ({ status, code, retryAfter });
const ok = <T>(value: T) => ({ value });

export function googleTokenVerifier(audience: string) {
  const google = new OAuth2Client({ clientId: audience, transporterOptions: { timeout: 5000 } });
  return async (idToken: string): Promise<GoogleClaims | undefined> => {
    // Fetch Google keys independently so upstream outages remain retryable.
    const { certs } = await google.getFederatedSignonCertsAsync();
    try {
      const ticket = await google.verifySignedJwtWithCertsAsync(idToken, certs, audience,
        ['accounts.google.com', 'https://accounts.google.com']);
      const claims = ticket.getPayload();
      if (!claims || !('nonce' in claims) || !isVerificationToken(claims.nonce)
        || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255
        || claims.exp * 1000 <= Date.now()) return;
      return { ...claims, nonce: claims.nonce };
    } catch {
      return undefined;
    }
  };
}

export function createGoogleIdentity(db: Pool, identity: IdentityService, rateKey: Buffer,
  verifyToken: (idToken: string) => Promise<GoogleClaims | undefined>, now = () => new Date()) {
  async function challenge(client: Pool | PoolClient, purpose: Purpose, session?: string) {
    const token = newToken();
    const nonce = newToken();
    await client.query(`INSERT INTO public.identity_google_challenges
      (token_digest, nonce_digest, purpose, session_digest, expires_at)
      VALUES ($1, $2, $3, $4, $5)`,
    [tokenDigest(token), tokenDigest(nonce), purpose, session ? tokenDigest(session) : null, new Date(+now() + duration)]);
    return { challenge: token, nonce };
  }

  async function verify(input: Credential, purpose: Purpose, session?: string): Promise<Result<Verified>> {
    const exists = await db.query(`SELECT 1 FROM public.identity_google_challenges
      WHERE token_digest = $1 AND purpose = $2 AND expires_at > $3 AND session_digest IS NOT DISTINCT FROM $4::bytea`,
    [tokenDigest(input.challenge), purpose, now(), session ? tokenDigest(session) : null]);
    if (!exists.rowCount) return fail(400);
    const claims = await verifyToken(input.idToken);
    if (!claims) return fail(401, 'invalid-google-credential');
    const email = normalizeEmail(claims.email);
    const authoritative = claims.email_verified === true
      && Boolean(email && (email.endsWith('@gmail.com')
        || (typeof claims.hd === 'string' && claims.hd.length > 0)));
    return ok({ subject: claims.sub, nonce: tokenDigest(claims.nonce), email, authoritative });
  }

  async function consume(client: PoolClient, input: Credential, google: Verified, purpose: Purpose, session?: string) {
    const result = await client.query(`DELETE FROM public.identity_google_challenges
      WHERE token_digest = $1 AND nonce_digest = $2 AND purpose = $3 AND expires_at > $4
        AND session_digest IS NOT DISTINCT FROM $5::bytea`,
    [tokenDigest(input.challenge), google.nonce, purpose, now(), session ? tokenDigest(session) : null]);
    return result.rowCount === 1;
  }

  async function linkedAccount(client: PoolClient, subject: string) {
    return (await client.query<ProfileAccount>(`SELECT a.account_id, a.email_normalized, a.verified_at, a.moderation_until
      FROM public.identity_google_links g JOIN public.identity_accounts a USING(account_id) WHERE g.google_subject = $1`,
    [subject])).rows[0];
  }

  function mapSession<T>(result: { status: 'invalidSession' | 'forbidden' } | { status: 'allowed'; value: Result<T> }) {
    return result.status === 'allowed' ? result.value : result.status === 'invalidSession' ? fail(401) : fail(403);
  }

  async function hasPassword(client: PoolClient, id: string) {
    const result = await client.query<{ configured: boolean }>(
      'SELECT password_hash IS NOT NULL AS configured FROM public.identity_accounts WHERE account_id = $1', [id]);
    return result.rows[0].configured;
  }

  async function currentPassword(client: PoolClient, account: ProfileAccount, session: { expires_at: Date; revoked_at: Date | null },
    at: Date, password: string) {
    if (!await hasPassword(client, account.account_id)) return fail(403, 'google-password-required');
    const result = await identity.checkCurrentPassword(client, account.account_id, session, at, password);
    if (result.kind === 'matches') return;
    if (result.kind === 'locked') return fail(429, 'password-change-temporarily-locked', result.retryAfter);
    if (result.kind === 'invalidSession') return fail(401);
    return fail(401, 'invalid-current-password');
  }

  return {
    async limit(ip: string) {
      const at = now();
      const key = createHmac('sha256', rateKey).update('google-identity:').update(ip).digest();
      const result = await db.query<{ attempts: number; expires_at: Date }>(`
        INSERT INTO public.identity_google_rate_windows AS w (rate_key, attempts, expires_at) VALUES ($1, 1, $2)
        ON CONFLICT (rate_key) DO UPDATE SET
          attempts = CASE WHEN w.expires_at <= $3 THEN 1 ELSE LEAST(w.attempts + 1, 121) END,
          expires_at = CASE WHEN w.expires_at <= $3 THEN EXCLUDED.expires_at ELSE w.expires_at END
        RETURNING attempts, expires_at`, [key, new Date(+at + 60_000), at]);
      const row = result.rows[0];
      return row.attempts > 120 ? Math.max(1, Math.ceil((+row.expires_at - +at) / 1000)) : 0;
    },

    async cleanup() {
      await db.query(`DELETE FROM public.identity_google_challenges WHERE token_digest IN (
        SELECT token_digest FROM public.identity_google_challenges WHERE expires_at <= $1
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [now()]);
      await db.query(`DELETE FROM public.identity_google_rate_windows WHERE rate_key IN (
        SELECT rate_key FROM public.identity_google_rate_windows WHERE expires_at <= $1
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [now()]);
    },

    async start(purpose: 'login' | 'register') {
      return ok(await challenge(db, purpose));
    },

    async startLink(session: string | undefined) {
      if (!session) return fail(401);
      return mapSession(await identity.withSession(session, false, async (client, account) => {
        if (!await hasPassword(client, account.account_id)) return fail(403, 'google-password-required');
        return ok(await challenge(client, 'link', session));
      }));
    },

    async preview(input: Credential) {
      const checked = await verify(input, 'register');
      if (!('value' in checked)) return checked;
      const google = checked.value;
      return transaction(db, async client => {
        if (!await consume(client, input, google, 'register')) return fail(400);
        if (await linkedAccount(client, google.subject)) return fail(409, 'google-already-linked');
        if (!google.email || !google.authoritative) return fail(403, 'google-email-not-eligible');
        const confirmation = newToken();
        await client.query(`INSERT INTO public.identity_google_challenges
          (token_digest, purpose, expires_at, google_subject, email_normalized) VALUES ($1, 'confirm', $2, $3, $4)`,
        [tokenDigest(confirmation), new Date(+now() + duration), google.subject, google.email]);
        return ok({ confirmation, email: google.email });
      });
    },

    async register(confirmation: string) {
      return transaction(db, async client => {
        const grant = (await client.query<Subject>(`DELETE FROM public.identity_google_challenges
          WHERE token_digest = $1 AND purpose = 'confirm' AND expires_at > $2 RETURNING google_subject, email_normalized`,
        [tokenDigest(confirmation), now()])).rows[0];
        if (!grant) return fail(400);
        if (await linkedAccount(client, grant.google_subject)) return fail(409, 'google-already-linked');
        // Keep the confirmation consumed if the Google subject is claimed concurrently.
        await client.query('SAVEPOINT google_registration');
        const at = now();
        const inserted = (await client.query<ProfileAccount>(`INSERT INTO public.identity_accounts
          (account_id, email_normalized, verified_at) VALUES ($1, $2, $3)
          ON CONFLICT (email_normalized) DO NOTHING RETURNING account_id, email_normalized, verified_at, moderation_until`,
        [randomUUID(), grant.email_normalized, at])).rows[0];
        if (!inserted) {
          return await linkedAccount(client, grant.google_subject) ? fail(409, 'google-already-linked')
            : fail(409, 'google-registration-unavailable');
        }
        const linked = await client.query(`INSERT INTO public.identity_google_links (account_id, google_subject)
          VALUES ($1, $2) ON CONFLICT DO NOTHING`, [inserted.account_id, grant.google_subject]);
        if (!linked.rowCount) {
          await client.query('ROLLBACK TO SAVEPOINT google_registration');
          return fail(409, 'google-already-linked');
        }
        return ok(await issueSession(client, inserted, at, true));
      });
    },

    async login(input: Credential) {
      const checked = await verify(input, 'login');
      if (!('value' in checked)) return checked;
      const google = checked.value;
      return transaction(db, async client => {
        if (!await consume(client, input, google, 'login')) return fail(400);
        const owner = await linkedAccount(client, google.subject);
        if (!owner) return fail(403, 'google-not-linked');
        // Match the password login lock order, then recheck the link under the account lock.
        const window = (await client.query<{ locked_until: Date | null }>(`
          INSERT INTO public.identity_login_windows (email_normalized, discard_after) VALUES ($1, $2)
          ON CONFLICT (email_normalized) DO UPDATE SET email_normalized = EXCLUDED.email_normalized
          RETURNING locked_until`, [owner.email_normalized, new Date(+now() + loginWindowMs)])).rows[0];
        const account = (await client.query<ProfileAccount>(`SELECT account_id, email_normalized, verified_at, moderation_until
          FROM public.identity_accounts WHERE account_id = $1 FOR UPDATE`, [owner.account_id])).rows[0];
        if (!account || (await linkedAccount(client, google.subject))?.account_id !== owner.account_id) {
          return fail(403, 'google-not-linked');
        }
        const at = now();
        if (window.locked_until && +window.locked_until > +at) {
          return fail(429, 'login-temporarily-locked', Math.ceil((+window.locked_until - +at) / 1000));
        }
        if (!canUseSession(account, at)) return fail(403);
        return ok(await issueSession(client, account, at, true));
      });
    },

    async state(session: string | undefined) {
      return mapSession(await identity.withSession(session, false, async (client, account) => {
        const result = await client.query('SELECT 1 FROM public.identity_google_links WHERE account_id = $1',
          [account.account_id]);
        return ok({ linked: Boolean(result.rowCount), hasPassword: await hasPassword(client, account.account_id) });
      }));
    },

    async link(session: string | undefined, input: Credential & { email: string; currentPassword: string }) {
      if (!session) return fail(401);
      const current = await identity.getCurrentSession(session);
      if (current.status !== 'current') return current.status === 'invalidSession' ? fail(401) : fail(403);
      const checked = await verify(input, 'link', session);
      if (!('value' in checked)) return checked;
      const google = checked.value;
      return mapSession(await identity.withSession(session, true, async (client, account, stored, at) => {
        if (!google.email || google.email !== normalizeEmail(input.email)) return fail(400);
        const passwordError = await currentPassword(client, account, stored, at, input.currentPassword);
        if (passwordError) return passwordError;
        if (!await consume(client, input, google, 'link', session)) return fail(400);
        const inserted = await client.query(`INSERT INTO public.identity_google_links (account_id, google_subject)
          VALUES ($1, $2) ON CONFLICT DO NOTHING`, [account.account_id, google.subject]);
        if (!inserted.rowCount && (await linkedAccount(client, google.subject))?.account_id !== account.account_id) {
          return fail(409, 'google-link-conflict');
        }
        return ok(undefined);
      }));
    },

    async unlink(session: string | undefined, password: string) {
      if (!session) return fail(401);
      return mapSession(await identity.withSession(session, true, async (client, account, stored, at) => {
        const passwordError = await currentPassword(client, account, stored, at, password);
        if (passwordError) return passwordError;
        await client.query('DELETE FROM public.identity_google_links WHERE account_id = $1', [account.account_id]);
        const atRevoke = now();
        const revoked = await client.query<{ token_digest: Buffer }>(`UPDATE public.identity_sessions SET revoked_at = $2
          WHERE account_id = $1 AND auth_method = 'google' AND revoked_at IS NULL AND expires_at > $2
          RETURNING token_digest`, [account.account_id, atRevoke]);
        const digest = tokenDigest(session);
        return ok({ sessionEnded: revoked.rows.some(row => row.token_digest.equals(digest)) });
      }));
    },
  };
}

export type GoogleIdentity = ReturnType<typeof createGoogleIdentity>;
