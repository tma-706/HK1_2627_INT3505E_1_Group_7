import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export function sql(input, database = 'campus') {
  return execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', database], { input, encoding: 'utf8', timeout: 15_000 }).trim();
}

export function fixturePasswordHash(password) {
  const hash = execFileSync('docker', ['compose', 'exec', '-T', 'core', 'node', '--input-type=module', '-e',
    "import { readFileSync } from 'node:fs'; import { hashPassword } from './dist/modules/identity/credentials.js'; process.stdout.write(await hashPassword(readFileSync(0, 'utf8')));"],
  { input: password, encoding: 'utf8', timeout: 15_000 });
  if (!/^scrypt\$32768\$8\$3\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(hash)) throw new Error('Invalid fixture password hash');
  return hash;
}

export function seedIdentity(run, password) {
  if (!/^uc-[a-f0-9]{24}$/.test(run)) throw new Error('Invalid synthetic test run');
  // Admin grants and aged tokens have no public setup operation.
  const hash = fixturePasswordHash(password);

  const admin = randomUUID(), adminWithoutGrant = randomUUID(), verification = randomUUID(), reset = randomUUID();
  const emailAdmin = run + '-admin@example.test';
  const emailAdminWithoutGrant = run + '-restricted@example.test';
  const expiredVerificationEmail = run + '-old-verify@example.test';
  const expiredResetEmail = run + '-old-reset@example.test';
  const expiredVerifyLink = randomBytes(32).toString('base64url');
  const expiredResetLink = randomBytes(32).toString('base64url');
  const digest = token => createHash('sha256').update(token).digest('hex');
  sql([
    'BEGIN;',
    'INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, role) VALUES',
    "('" + admin + "', '" + emailAdmin + "', '" + hash + "', now(), 'admin'),",
    "('" + adminWithoutGrant + "', '" + emailAdminWithoutGrant + "', '" + hash + "', now(), 'admin'),",
    "('" + verification + "', '" + expiredVerificationEmail + "', '" + hash + "', NULL, 'member'),",
    "('" + reset + "', '" + expiredResetEmail + "', '" + hash + "', now(), 'member');",
    "INSERT INTO public.account_lookup_permissions VALUES ('" + admin + "');",
    'INSERT INTO public.identity_verification_tokens (token_digest, account_id, issued_at, expires_at) VALUES',
    "(decode('" + digest(expiredVerifyLink) + "', 'hex'), '" + verification + "', now() - interval '16 min', now() - interval '1 min');",
    'INSERT INTO public.identity_password_reset_tokens (token_digest, account_id, issued_at, expires_at) VALUES',
    "(decode('" + digest(expiredResetLink) + "', 'hex'), '" + reset + "', now() - interval '31 min', now() - interval '1 min');",
    'COMMIT;',
  ].join('\n'));
  return { emailAdmin, emailAdminWithoutGrant, expiredVerificationEmail, expiredResetEmail, expiredVerifyLink, expiredResetLink };
}

export function verifyPublicationOutbox(email, type) {
  if (!/^uc-[a-f0-9]{24}-a@example\.test$/.test(email)) throw new Error('Invalid synthetic member address');
  if (type !== 'found' && type !== 'lost') throw new Error('Invalid publication fixture type');
  return sql([
    "SELECT CONCAT(COUNT(DISTINCT post.post_id), ':', COUNT(events.event_id))",
    'FROM public.posts post',
    'JOIN public.identity_accounts account ON account.account_id = post.author_account_id',
    'JOIN public.post_drafts draft ON draft.published_post_id = post.post_id',
    'LEFT JOIN public.post_match_outbox events ON events.post_id = post.post_id AND events.revision = draft.revision',
    "WHERE account.email_normalized = '" + email + "' AND post.type = '" + type + "' GROUP BY post.type;",
  ].join('\n')) === '1:1';
}
