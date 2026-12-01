import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025';

function compose(...args) {
  return execFileSync('docker', ['compose', ...args], { encoding: 'utf8', timeout: 20_000 }).trim();
}

function job(email) {
  const result = compose('exec', '-T', 'db', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin',
    '-d', 'campus', '-c', `
    SELECT json_build_object('eventId', job.event_id, 'state', job.state, 'attempts', job.attempts,
      'reason', job.terminal_reason, 'cleared', job.encrypted_token IS NULL)
    FROM public.identity_email_jobs job
    JOIN public.identity_verification_tokens token USING (token_digest)
    JOIN public.identity_accounts account ON account.account_id = token.account_id
    WHERE account.email_normalized = '${email}';`);
  return JSON.parse(result);
}

async function register() {
  const email = `sprint1-mail-${randomUUID()}@example.test`;
  const response = await fetch(gateway + '/api/v1/accounts', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Synthetic-worker-check-927' }),
  });
  assert.equal(response.status, 202);
  return email;
}

async function waitFor(read, ready, ms, label) {
  const deadline = performance.now() + ms;
  while (performance.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await delay(250);
  }
  assert.fail(label);
}

async function mailCount(email) {
  try {
    const response = await fetch(mailbox + '/api/v1/messages?limit=100', { signal: AbortSignal.timeout(2000) });
    if (response.ok) {
      const { messages } = await response.json();
      return (messages ?? []).filter(mail => mail.To.some(recipient => recipient.Address === email)).length;
    }
  } catch {
    // Mailpit may still be starting after the outage.
  }
  return undefined;
}

compose('stop', 'mailbox');
try {
  const recoverable = await register();
  const first = await waitFor(() => job(recoverable), value => value.state === 'PENDING' && value.attempts === 1,
    15_000, 'Worker did not schedule a retry during the Mailpit outage');
  compose('start', 'mailbox');
  const sent = await waitFor(() => job(recoverable), value => value.state === 'SENT', 25_000,
    'Worker did not deliver the retried verification email');
  assert.equal(sent.eventId, first.eventId);
  assert.ok(sent.attempts >= 2 && sent.attempts <= 4);
  assert.equal(sent.cleared, true);
  const delivered = await waitFor(() => mailCount(recoverable), count => count !== undefined, 10_000,
    'Mailpit did not become available after restart');
  assert.equal(delivered, 1);

  compose('stop', 'mailbox');
  const terminal = await register();
  const dead = await waitFor(() => job(terminal), value => value.state === 'DEAD', 80_000,
    'Worker did not exhaust delivery attempts while Mailpit was down');
  assert.deepEqual({ ...dead, eventId: undefined },
    { eventId: undefined, state: 'DEAD', attempts: 4, reason: 'delivery_failed', cleared: true });
  compose('start', 'mailbox');
  assert.equal(await waitFor(() => mailCount(terminal), count => count !== undefined, 10_000,
    'Mailpit did not become available after the terminal delivery check'), 0);
  assert.deepEqual(job(terminal), dead);
  console.log('UC01 Worker verification email retry, recovery and terminal failure verified.');
} finally {
  compose('start', 'mailbox');
}
