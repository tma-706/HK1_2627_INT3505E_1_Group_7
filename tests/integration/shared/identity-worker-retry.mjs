import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sql } from '../fixtures.mjs';

function worker(database, input, step) {
  try {
    return execFileSync('docker', [
      'compose', 'exec', '-T', '-e', 'PGDATABASE=' + database, 'worker', 'node', '--input-type=module',
    ], { input, encoding: 'utf8', timeout: 45_000 }).trim();
  } catch (error) {
    // The child source includes synthetic delivery tokens. Report the failed step only.
    throw new Error(`Email Worker integration failed at ${step} (exit ${error.status ?? 'unknown'})`);
  }
}

export function checkEmailRetry(purpose) {
  const reset = purpose === 'passwordReset';
  const database = 'lf_mail_retry_' + randomBytes(8).toString('hex');
  const jobs = reset ? 'identity_password_reset_jobs' : 'identity_email_jobs';
  const tokens = reset ? 'identity_password_reset_tokens' : 'identity_verification_tokens';
  const key = randomBytes(32).toString('hex');
  const issuedAt = new Date().toISOString();
  const fixtures = ['recover', 'exhaust'].map(kind => ({
    kind, accountId: randomUUID(), eventId: randomUUID(), token: randomBytes(32).toString('base64url'),
    email: kind + '@example.test',
  }));
  sql('CREATE DATABASE ' + database);
  try {
    // Isolated database keeps the running Compose Worker from claiming these jobs.
    execFileSync('docker', [
      'compose', 'run', '--rm', '--no-deps', '-T', '-e', 'PGDATABASE=' + database, 'migrate',
      'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'seed_public_posts=false', '-f', '/sql/init-local.sql',
    ], { timeout: 120_000, stdio: ['ignore', 'ignore', 'pipe'] });
    const encrypted = JSON.parse(worker(database, `
      import { encryptToken } from './dist/modules/identity/credentials.js';
      const key = Buffer.from('${key}', 'hex');
      console.log(JSON.stringify(${JSON.stringify(fixtures)}.map(item => encryptToken(item.token, key, item.eventId))));
    `, 'fixture encryption'));
    for (const [index, fixture] of fixtures.entries()) {
      assert.match(encrypted[index], /^[A-Za-z0-9_-]+$/);
      const digest = createHash('sha256').update(fixture.token).digest('hex');
      sql(`BEGIN;
        INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at)
        VALUES ('${fixture.accountId}', '${fixture.email}', 'unused-fixture', ${reset ? `'${issuedAt}'` : 'NULL'});
        INSERT INTO public.${tokens} (token_digest, account_id, issued_at, expires_at)
        VALUES (decode('${digest}', 'hex'), '${fixture.accountId}', '${issuedAt}',
          timestamptz '${issuedAt}' + interval '${reset ? 30 : 15} minutes');
        INSERT INTO public.${jobs} (event_id, token_digest, encrypted_token, next_attempt_at)
        VALUES ('${fixture.eventId}', decode('${digest}', 'hex'), '${encrypted[index]}',
          timestamptz '${issuedAt}' + interval '${index * 60} seconds');
        COMMIT;`, database);
    }
    worker(database, `
      import assert from 'node:assert/strict';
      import pg from 'pg';
      import { createEmailWorker } from './dist/modules/identity/email-jobs.js';
      const db = new pg.Pool();
      const fixtures = ${JSON.stringify(fixtures)};
      const issued = Date.parse('${issuedAt}');
      let now = issued;
      const delivered = [];
      const attempts = new Map();
      const worker = createEmailWorker(db, Buffer.from('${key}', 'hex'), async mail => {
        const fixture = fixtures.find(item => item.email === mail.email);
        delivered.push([mail.eventId, mail.token === fixture?.token]);
        const count = (attempts.get(mail.email) ?? 0) + 1;
        attempts.set(mail.email, count);
        if (fixture?.kind !== 'recover' || count === 1) throw new Error('Synthetic mail delivery failure');
      }, () => new Date(now), '${purpose}');
      try {
        assert.equal(await worker.processNext(), 'retry');
        now += 4999;
        assert.equal(await worker.processNext(), 'idle');
        now += 1;
        assert.equal(await worker.processNext(), 'sent');
        now = issued + 60000;
        for (const [index, delay] of [0, 5000, 10000, 20000].entries()) {
          now += delay;
          assert.equal(await worker.processNext(), index < 3 ? 'retry' : 'dead');
        }
        assert.equal(await worker.processNext(), 'idle');
        assert.deepEqual(delivered, [
          ...Array(2).fill([fixtures[0].eventId, true]),
          ...Array(4).fill([fixtures[1].eventId, true]),
        ]);
      } finally {
        await db.end();
      }
    `, 'delivery, backoff and terminal state');
    const outcomes = sql(`SELECT state, attempts, coalesce(terminal_reason, ''), encrypted_token IS NULL, lease_id IS NULL,
        EXTRACT(EPOCH FROM expires_at - issued_at)::int
      FROM public.${jobs} JOIN public.${tokens} USING (token_digest) ORDER BY attempts;`, database);
    const lifetime = reset ? 1800 : 900;
    assert.equal(outcomes, `SENT|2||t|t|${lifetime}\nDEAD|4|delivery_failed|t|t|${lifetime}`);
  } finally {
    sql('DROP DATABASE ' + database);
  }
}
