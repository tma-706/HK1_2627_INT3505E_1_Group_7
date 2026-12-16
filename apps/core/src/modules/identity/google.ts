import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import type { Pool, PoolClient } from 'pg';
import { tokenDigest } from './credentials.js';
import { transaction } from '../../shared/transaction.js';
import { canUseSession, isVerificationToken, normalizeEmail } from './policy.js';
import { issueSession } from './sessions.js';

type Credential = { challenge: string; idToken: string };
type GoogleClaims = { sub: string; nonce: string; email?: string; email_verified?: boolean; hd?: string };
type Verified = { subject: string; nonce: Buffer; email: string | null; authoritative: boolean };
type Result<T> = { value: T } | { status: 400 | 401 | 403 | 409 | 429; code?: string; retryAfter?: number };
type Subject = { google_subject: string; email_normalized: string };
type GoogleAccount = { account_id: string; verified_at: Date | null; moderation_until: Date | null };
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

export function createGoogleIdentity(db: Pool, rateKey: Buffer,
  verifyToken: (idToken: string) => Promise<GoogleClaims | undefined>, now = () => new Date()) {
  async function verify(input: Credential): Promise<Result<Verified>> {
    const exists = await db.query(`SELECT 1 FROM public.identity_google_challenges
      WHERE token_digest = $1 AND purpose = 'continue' AND expires_at > $2`, [tokenDigest(input.challenge), now()]);
    if (!exists.rowCount) return fail(400);
    const claims = await verifyToken(input.idToken);
    if (!claims) return fail(401, 'invalid-google-credential');
    const email = normalizeEmail(claims.email);
    const authoritative = claims.email_verified === true
      && Boolean(email && (email.endsWith('@gmail.com')
        || (typeof claims.hd === 'string' && claims.hd.length > 0)));
    return ok({ subject: claims.sub, nonce: tokenDigest(claims.nonce), email, authoritative });
  }

  async function googleAccount(client: PoolClient, subject: string) {
    return (await client.query<GoogleAccount>(`SELECT a.account_id, a.verified_at, a.moderation_until
      FROM public.identity_google_links g JOIN public.identity_accounts a USING (account_id)
      WHERE g.google_subject = $1 AND g.retired_at IS NULL AND a.password_hash IS NULL
      FOR SHARE OF a`, [subject])).rows[0];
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
        ORDER BY expires_at, token_digest LIMIT 1000)`, [now()]);
      await db.query(`DELETE FROM public.identity_google_rate_windows WHERE rate_key IN (
        SELECT rate_key FROM public.identity_google_rate_windows WHERE expires_at <= $1
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`, [now()]);
    },

    async start() {
      const challenge = newToken();
      const nonce = newToken();
      await db.query(`INSERT INTO public.identity_google_challenges (token_digest, nonce_digest, purpose, expires_at)
        VALUES ($1, $2, 'continue', $3)`, [tokenDigest(challenge), tokenDigest(nonce), new Date(+now() + duration)]);
      return ok({ challenge, nonce });
    },

    async continueWithGoogle(input: Credential) {
      const checked = await verify(input);
      if (!('value' in checked)) return checked;
      const google = checked.value;
      return transaction(db, async client => {
        const consumed = await client.query(`DELETE FROM public.identity_google_challenges
          WHERE token_digest = $1 AND nonce_digest = $2 AND purpose = 'continue' AND expires_at > $3`,
        [tokenDigest(input.challenge), google.nonce, now()]);
        if (!consumed.rowCount) return fail(400);
        const account = await googleAccount(client, google.subject);
        if (account) {
          const at = now();
          if (!canUseSession(account, at)) return fail(403);
          return ok({ status: 'signedIn' as const, session: await issueSession(client, account, at, true) });
        }
        if (!google.email || !google.authoritative) return fail(403, 'google-email-not-eligible');
        const confirmation = newToken();
        await client.query(`INSERT INTO public.identity_google_challenges
          (token_digest, purpose, expires_at, google_subject, email_normalized) VALUES ($1, 'confirm', $2, $3, $4)`,
        [tokenDigest(confirmation), new Date(+now() + duration), google.subject, google.email]);
        return ok({ status: 'confirmationRequired' as const, confirmation, email: google.email });
      });
    },

    async register(confirmation: string) {
      return transaction(db, async client => {
        const grant = (await client.query<Subject>(`DELETE FROM public.identity_google_challenges
          WHERE token_digest = $1 AND purpose = 'confirm' AND expires_at > $2 RETURNING google_subject, email_normalized`,
        [tokenDigest(confirmation), now()])).rows[0];
        if (!grant) return fail(400);
        if (await googleAccount(client, grant.google_subject)) return fail(409, 'google-already-registered');
        // Roll back an account created for a Google subject claimed by a concurrent request.
        await client.query('SAVEPOINT google_registration');
        const at = now();
        const account = (await client.query<GoogleAccount>(`INSERT INTO public.identity_accounts
          (account_id, email_normalized, verified_at) VALUES ($1, $2, $3)
          RETURNING account_id, verified_at, moderation_until`, [randomUUID(), grant.email_normalized, at])).rows[0];
        const claimed = await client.query(`INSERT INTO public.identity_google_links (account_id, google_subject)
          VALUES ($1, $2) ON CONFLICT DO NOTHING`, [account.account_id, grant.google_subject]);
        if (!claimed.rowCount) {
          await client.query('ROLLBACK TO SAVEPOINT google_registration');
          return fail(409, 'google-already-registered');
        }
        return ok(await issueSession(client, account, at, true));
      });
    },
  };
}

export type GoogleIdentity = ReturnType<typeof createGoogleIdentity>;
