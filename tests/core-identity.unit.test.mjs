import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import {
  decryptToken, encryptToken, hashPassword, loadOutboxKey, passwordMatches, tokenDigest,
} from '../apps/core/dist/modules/identity/credentials.js';
import { configureVerificationSender, startVerificationEmailWorker } from '../apps/core/dist/modules/identity/email-runner.js';
import { registerIdentityRoutes } from '../apps/core/dist/modules/identity/routes.js';
import { createEmailWorker, mailpitSender, resendSender } from '../apps/core/dist/modules/identity/email-jobs.js';
import {
  createIdentityService, isRegistrationPassword, isVerificationToken, normalizeEmail,
} from '../apps/core/dist/modules/identity/service.js';
import { scriptedDb } from './support/scripted-db.mjs';

const at = new Date('2026-12-04T03:00:00Z');
const future = new Date(+at + 60_000);
const key = Buffer.alloc(32, 7);
const token = 'a'.repeat(43);
const email = 'user@example.test';
const password = 'Pha\u0301t hien do vat 123';
const account = { account_id: 'member', verified_at: at, moderation_until: null, role: 'member' };
const begin = { sql: /^BEGIN$/ };
const commit = { sql: /^COMMIT$/ };
const identity = db => createIdentityService(db, key, () => at);
const receipt = { sql: /INSERT INTO public.identity_email_receipts/,
  check: ([id, time]) => { assert.match(id, /^[0-9a-f-]{36}$/); assert.equal(time, at); } };

test('normalizeEmail canonicalizes input and rejects malformed local and domain labels', () => {
  assert.equal(normalizeEmail('  User+tag@Example.TEST  '), 'user+tag@example.test');
  for (const value of [null, 'a..b@example.test', 'user@-host.test', 'a'.repeat(65) + '@example.test']) {
    assert.equal(normalizeEmail(value), null);
  }
});

test('registration passwords count Unicode code points and session tokens use the expected alphabet', () => {
  for (const [length, accepted] of [[14, false], [15, true], [128, true], [129, false]]) {
    assert.equal(isRegistrationPassword('🔑'.repeat(length)), accepted);
  }
  for (const value of [null, 'a'.repeat(42), 'a'.repeat(42) + '+']) assert.equal(isVerificationToken(value), false);
  assert.equal(isVerificationToken(token), true);
});

test('password hashes use distinct salts and compare NFC-equivalent passwords', async () => {
  const hash = await hashPassword(password);
  const other = await hashPassword(password);
  assert.match(hash, /^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/);
  assert.notEqual(hash, other);
  assert.equal(await passwordMatches(password.normalize('NFC'), hash), true);
  assert.equal(await passwordMatches('A different password', hash), false);
  assert.equal(await passwordMatches(password, 'invalid-format'), false);
});

test('outbox token cryptography binds the encrypted token to its event', () => {
  const envelope = encryptToken(token, key, 'event-1');
  assert.equal(decryptToken(envelope, key, 'event-1'), token);
  assert.throws(() => decryptToken(envelope, key, 'event-2'));
  assert.throws(() => decryptToken(envelope, Buffer.alloc(32, 1), 'event-1'));
});

test('withSession checks expiry and account state before invoking the operation', async () => {
  const owner = { sql: /SELECT account_id FROM public.identity_sessions/, rows: [{ account_id: account.account_id }] };
  const loadAccount = { sql: /FROM public.identity_accounts .*FOR SHARE/, rows: [account] };
  const session = { sql: /SELECT expires_at, revoked_at FROM public.identity_sessions/,
    rows: [{ expires_at: future, revoked_at: null }] };
  const cases = [
    [[], 'invalidSession', 'short'],
    [[begin, owner, loadAccount, { ...session, rows: [{ expires_at: at, revoked_at: null }] }, commit], 'invalidSession'],
    [[begin, owner, { ...loadAccount, rows: [{ ...account, verified_at: null }] }, session, commit], 'forbidden'],
    [[begin, owner, { ...loadAccount, rows: [{ ...account, moderation_until: future }] }, session, commit], 'forbidden'],
    [[begin, owner, loadAccount, session, commit], 'allowed'],
  ];
  for (const [steps, status, input = token] of cases) {
    const db = scriptedDb(...steps);
    let calls = 0;
    const result = await identity(db).withSession(input, false, async (_, row) => {
      calls++;
      assert.equal(row.account_id, account.account_id);
      return 'operation-result';
    });
    assert.deepEqual(result, status === 'allowed' ? { status, value: 'operation-result' } : { status });
    assert.equal(calls, status === 'allowed' ? 1 : 0);
    db.assertDone();
  }
});

test('revokeCurrentSession is idempotent for a previously revoked session', async () => {
  for (const revoked_at of [null, at]) {
    const db = scriptedDb(begin,
      { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
      { sql: /FROM public.identity_accounts .*FOR SHARE/, rows: [account] },
      { sql: /FROM public.identity_sessions .*FOR UPDATE/, rows: [{ expires_at: future, revoked_at }] },
      ...(!revoked_at ? [{ sql: /UPDATE public.identity_sessions SET revoked_at/,
        check: ([digest, time]) => { assert.deepEqual(digest, tokenDigest(token)); assert.equal(time, at); } }] : []),
      commit);
    assert.deepEqual(await identity(db).revokeCurrentSession(token), { status: 'revoked' });
    db.assertDone();
  }
});

test('register stages verification only for a new account and returns the same receipt shape', async () => {
  for (const newAccount of [true, false]) {
    const db = scriptedDb(begin, { sql: /INSERT INTO public.identity_accounts.*ON CONFLICT/,
      rows: newAccount ? [account] : [] },
    ...(newAccount ? [
      { sql: /INSERT INTO public.identity_verification_tokens/, check: ([digest, id, issuedAt, expiresAt]) => {
        assert.equal(digest.length, 32);
        assert.deepEqual([id, issuedAt, +expiresAt], [account.account_id, at, +at + 15 * 60_000]);
      } },
      { sql: /INSERT INTO public.identity_email_jobs/, check: ([id, digest, encrypted]) => {
        assert.deepEqual(tokenDigest(decryptToken(encrypted, key, id)), digest);
      } },
    ] : []), receipt, commit);
    const result = await identity(db).register(email, password);
    assert.match(result.requestId, /^[0-9a-f-]{36}$/);
    assert.equal(result.status, 'received');
    assert.equal(result.receivedAt, at.toISOString());
    db.assertDone();
  }
});

test('verify consumes a live token and skips writes for an expired token', async () => {
  for (const expires_at of [at, future]) {
    const db = scriptedDb(begin,
      { sql: /SELECT account_id FROM public.identity_verification_tokens/, rows: [account] },
      { sql: /FROM public.identity_accounts.*FOR UPDATE/, rows: [{ ...account, verified_at: null }] },
      { sql: /SELECT account_id, expires_at, consumed_at/, rows: [{ expires_at, consumed_at: null }] },
      ...(expires_at === future ? [{ sql: /UPDATE public.identity_verification_tokens SET consumed_at/ },
        { sql: /UPDATE public.identity_accounts SET verified_at/ }] : []), commit);
    assert.equal(await identity(db).verify(token), expires_at === at ? 'gone' : 'verified');
    db.assertDone();
  }
});

test('resend rejects requests beyond the verification rate limit', async () => {
  const accepted_at = [1, 2, 3].map(seconds => new Date(+at - seconds * 1000)).reverse();
  const db = scriptedDb(begin, { sql: /INSERT INTO public.identity_resend_windows/ },
    { sql: /SELECT accepted_at FROM public.identity_resend_windows/, rows: [{ accepted_at }] }, commit);
  assert.deepEqual(await identity(db).resend(email), { retryAfter: 897 });
  db.assertDone();
});

test('requestPasswordReset issues a receipt for an unknown account without scheduling mail', async () => {
  const db = scriptedDb(begin,
    { sql: /INSERT INTO public.identity_password_reset_windows/, rows: [{ first_at: null, resent_at: [] }] },
    { sql: /FROM public.identity_accounts.*FOR SHARE/ },
    { sql: /UPDATE public.identity_password_reset_windows/,
      check: args => assert.deepEqual(args, [email, at, [], new Date(+at + 15 * 60_000)]) },
    receipt, commit);
  const result = await identity(db).requestPasswordReset(email);
  assert.equal(result.receipt.status, 'received');
  db.assertDone();
});

test('resetPassword rejects consumed, revoked and expired tokens without opening a write transaction', async () => {
  for (const overrides of [{ consumed_at: at }, { revoked_at: at }, { expires_at: at }]) {
    const db = scriptedDb({ sql: /FROM public.identity_password_reset_tokens t JOIN/,
      rows: [{ ...account, expires_at: future, consumed_at: null, revoked_at: null, ...overrides }] });
    assert.equal(await identity(db).resetPassword(token, password), 'gone');
    db.assertDone();
  }
});

test('resetPassword updates the password, consumes its token and revokes other tokens and sessions', async () => {
  const active = { ...account, expires_at: future, consumed_at: null, revoked_at: null };
  const db = scriptedDb({ sql: /FROM public.identity_password_reset_tokens t JOIN/, rows: [active] },
    begin, { sql: /FROM public.identity_accounts.*FOR UPDATE/, rows: [account] },
    { sql: /SELECT account_id, expires_at, consumed_at, revoked_at/, rows: [active] },
    { sql: /UPDATE public.identity_accounts SET password_hash/, check: ([id, hash]) => {
      assert.equal(id, account.account_id);
      assert.match(hash, /^scrypt\$/);
    } },
    { sql: /SET consumed_at/, check: args => assert.deepEqual(args, [tokenDigest(token), at]) },
    { sql: /UPDATE public.identity_password_reset_tokens SET revoked_at/ },
    { sql: /UPDATE public.identity_sessions SET revoked_at/ }, commit);
  assert.equal(await identity(db).resetPassword(token, password), 'reset');
  db.assertDone();
});

test('createPasswordSession reports Retry-After for a login that is already locked', async () => {
  const db = scriptedDb({ sql: /SELECT \(SELECT password_hash/, rows: [{ locked_until: new Date(+at + 1200) }] });
  assert.deepEqual(await identity(db).createPasswordSession(email, password), { status: 'locked', retryAfter: 2 });
  db.assertDone();
});

test('createPasswordSession locks the fifth failed attempt and clears the failure window', async () => {
  const hash = await hashPassword(password);
  const previous = [1, 2, 3, 4].map(seconds => new Date(+at - seconds * 1000));
  const db = scriptedDb(
    { sql: /SELECT \(SELECT password_hash/, rows: [{ password_hash: hash, locked_until: null }] },
    begin,
    { sql: /INSERT INTO public.identity_login_windows/, rows: [{ failures: previous, locked_until: null }] },
    { sql: /FROM public.identity_accounts.*FOR SHARE/, rows: [{ ...account, password_hash: hash }] },
    { sql: /UPDATE public.identity_login_windows SET failures =/, check: args => {
      const until = new Date(+at + 15 * 60_000);
      assert.deepEqual(args, [email, [], until, until]);
    } },
    commit);
  assert.deepEqual(await identity(db).createPasswordSession(email, 'different password'), { status: 'locked', retryAfter: 900 });
  db.assertDone();
});

test('changePassword returns invalidSession for invalid tokens and reports the temporary lock for a valid session', async () => {
  const empty = scriptedDb();
  assert.deepEqual(await identity(empty).changePassword('invalid', password, 'new password'), { status: 'invalidSession' });
  empty.assertDone();
  const db = scriptedDb(begin,
    { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
    { sql: /FROM public.identity_accounts .*FOR NO KEY UPDATE/, rows: [account] },
    { sql: /SELECT expires_at, revoked_at FROM public.identity_sessions/, rows: [{ expires_at: future, revoked_at: null }] },
    { sql: /FROM public.password_change_windows/, rows: [{ locked_until: future }] }, commit);
  assert.deepEqual(await identity(db).changePassword(token, password, 'new password'), { status: 'allowed', value: { kind: 'locked', retryAfter: 60 } });
  db.assertDone();
});

test('session transaction rolls back when the operation fails', async () => {
  const failure = new Error('Synthetic operation failure');
  const db = scriptedDb(begin,
    { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
    { sql: /FROM public.identity_accounts .*FOR SHARE/, rows: [account] },
    { sql: /SELECT expires_at, revoked_at FROM public.identity_sessions/, rows: [{ expires_at: future, revoked_at: null }] },
    { sql: /^ROLLBACK$/ });
  await assert.rejects(identity(db).withSession(token, false, () => { throw failure; }), error => error === failure);
  db.assertDone();
});

test('prunePasswordSessions uses the same cutoff for sessions and both rate-limit windows', async () => {
  const db = scriptedDb(...['identity_sessions', 'identity_login_windows', 'identity_password_reset_windows']
    .map(table => ({ sql: new RegExp('DELETE FROM public\\.' + table + '.*<= \\$1'), check: args => assert.deepEqual(args, [at]) })));
  await identity(db).prunePasswordSessions();
  db.assertDone();
});

test('email worker marks jobs sent, retries with backoff, or closes expired jobs', async () => {
  const job = { event_id: 'event-1', lease_id: 'lease-1', encrypted_token: encryptToken(token, key, 'event-1'), attempts: 2 };
  for (const mode of ['sent', 'retry', 'closed']) {
    const db = scriptedDb(
      { sql: /WITH due .*SET state = 'DEAD'/, check: args => assert.deepEqual(args, [at, 4]) },
      { sql: /WITH candidate .*SET state = 'SENDING'/,
        check: ([now, max, , leaseUntil]) => assert.deepEqual([now, max, +leaseUntil], [at, 4, +at + 30_000]), rows: [job] },
      { sql: /SELECT account.email_normalized/, rows: [{ email_normalized: email,
        expires_at: mode === 'closed' ? at : future, invalidated: false }] },
      mode === 'retry'
        ? { sql: /SET state = 'PENDING'/, check: args => assert.deepEqual(args, ['event-1', 'lease-1', new Date(+at + 10_000)]) }
        : { sql: /SET state = \$3, terminal_reason/, check: args => assert.deepEqual(args,
          ['event-1', 'lease-1', mode === 'sent' ? 'SENT' : 'DEAD', mode === 'sent' ? null : 'expired']) });
    let sends = 0;
    const worker = createEmailWorker(db, key, async payload => {
      sends++;
      assert.deepEqual(payload, { email, token, eventId: 'event-1' });
      if (mode === 'retry') throw new Error('Synthetic provider failure');
    }, () => at);
    assert.equal(await worker.processNext(), mode);
    assert.equal(sends, mode === 'closed' ? 0 : 1);
    db.assertDone();
  }
});

test('loadOutboxKey requires exactly 32 bytes of hexadecimal configuration', () => {
  assert.deepEqual(loadOutboxKey('07'.repeat(32)), key);
  for (const value of [undefined, '07', 'zz'.repeat(32)]) assert.throws(() => loadOutboxKey(value), /32 bytes/);
});

test('mail sender keeps verification secrets in the URL fragment and rejects provider failures', async t => {
  let providerStatus = 200;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, 'https://mail.example.test/api/v1/send');
    assert.equal(options.redirect, 'error');
    const message = JSON.parse(options.body);
    assert.deepEqual(message.To, [{ Email: email }]);
    assert.equal(message.Headers['Message-ID'], '<fixture-event@campus-lost-found.test>');
    const link = new URL(message.Text.split('\n')[1]);
    assert.equal(link.search, '');
    assert.equal(new URLSearchParams(link.hash.slice(1)).get('token'), token);
    return new Response(null, { status: providerStatus });
  });
  const send = mailpitSender(new URL('https://mail.example.test'), new URL('https://app.example.test/reset'), 'passwordReset');
  const args = { email, token, eventId: 'fixture-event' };
  await send(args);
  providerStatus = 503;
  await assert.rejects(send(args), /could not be delivered/);
});

test('Resend sender keeps a stable idempotency key across retries and keeps the token in the fragment', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer re_fixture');
    requests.push({ key: options.headers['Idempotency-Key'], message: JSON.parse(options.body) });
    return new Response(null, { status: requests.length === 1 ? 503 : 200 });
  });
  const from = 'no-reply@example.test';
  const linkUrl = new URL('https://app.example.test/verify');
  const send = resendSender('re_fixture', from, linkUrl);
  const job = { email, token, eventId: 'fixture-event' };
  await assert.rejects(send(job), /could not be delivered/);
  await send(job);
  assert.deepEqual(requests[0], requests[1]);
  const { key: idempotencyKey, message } = requests[0];
  assert.equal(idempotencyKey, 'identity/verification/fixture-event');
  assert.equal(message.from, `Campus Lost & Found <${from}>`);
  assert.deepEqual(message.to, [email]);
  assert.match(message.text, /dán đường link rồi bấm Xác thực email/);
  const link = new URL(message.text.split('\n').at(-1));
  assert.equal(link.search, '');
  assert.equal(new URLSearchParams(link.hash.slice(1)).get('token'), token);
});

test('the inline verification worker uses Resend and finishes an active job before stopping', async t => {
  assert.throws(() => configureVerificationSender({}), /LF_RESEND_API_KEY/);
  const send = configureVerificationSender({ LF_RESEND_API_KEY: 're_fixture',
    LF_RESEND_FROM_EMAIL: 'no-reply@example.test' });
  const started = Promise.withResolvers();
  const provider = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers['Idempotency-Key'], 'identity/verification/event-1');
    assert.deepEqual(JSON.parse(options.body).to, [email]);
    started.resolve();
    return provider.promise;
  });
  const job = { event_id: 'event-1', lease_id: 'lease-1', encrypted_token: encryptToken(token, key, 'event-1'), attempts: 1 };
  const db = scriptedDb(
    { sql: /WITH due/ },
    { sql: /WITH candidate/, rows: [job] },
    { sql: /SELECT account.email_normalized/, rows: [
      { email_normalized: email, expires_at: new Date(Date.now() + 60_000), invalidated: false },
    ] },
    { sql: /SET state = \$3/, check: args => assert.deepEqual(args, ['event-1', 'lease-1', 'SENT', null]) },
  );
  const info = t.mock.fn();
  const error = t.mock.fn();
  const worker = startVerificationEmailWorker(db, key, send, { info, error });
  await started.promise;
  const stopping = worker.stop();
  provider.resolve(new Response(null, { status: 200 }));
  await stopping;
  db.assertDone();
  assert.equal(info.mock.calls[0].arguments[0], 'Verification email worker: sent');
  assert.equal(error.mock.callCount(), 0);
});

test('Identity HTTP validates inputs and translates receipts, token states and session results', async t => {
  const app = Fastify();
  t.after(() => app.close());
  const received = { requestId: 'receipt-1', status: 'received' };
  const session = { accountId: account.account_id };
  let limited = false;
  let expired = false;
  let fail = false;
  await registerIdentityRoutes(app, {
    async register(actualEmail, actualPassword) {
      assert.deepEqual([actualEmail, actualPassword], [email, password]);
      if (fail) throw new Error('Synthetic database outage');
      return received;
    },
    async getReceipt(id) { return id === received.requestId ? received : null; },
    async verify(value) { assert.equal(value, token); return expired ? 'gone' : 'verified'; },
    async resend() { return limited ? { retryAfter: 5 } : { receipt: received }; },
    async requestPasswordReset() { return limited ? { retryAfter: 5 } : { receipt: received }; },
    async resetPassword(value, next) {
      assert.deepEqual([value, next], [token, password]);
      return expired ? 'gone' : 'reset';
    },
    async createPasswordSession() {
      return limited ? { status: 'locked', retryAfter: 5 } : { status: 'created', session };
    },
    async getCurrentSession(value) { assert.equal(value, token); return { status: 'current', session }; },
    async revokeCurrentSession(value) {
      assert.equal(value, token);
      return expired ? { status: 'invalidSession' } : { status: 'revoked' };
    },
  });
  const send = (method, path, payload, authorized = false) => app.inject({
    method, url: '/api/v1' + path, payload, headers: authorized ? { authorization: 'Bearer ' + token } : {},
  });
  for (const path of ['/accounts', '/email-verifications', '/email-verification-requests',
    '/password-reset-requests', '/password-resets', '/auth/sessions']) {
    assert.equal((await send('POST', path, {})).statusCode, 400, path);
  }
  const user = { email, password };
  const reset = { token, newPassword: password };
  const registration = await send('POST', '/accounts', user);
  assert.equal(registration.statusCode, 202);
  assert.equal(registration.headers.location, '/api/v1/email-request-status/receipt-1');
  assert.deepEqual((await app.inject({ url: registration.headers.location })).json(), received);
  assert.equal((await send('GET', '/email-request-status/absent')).statusCode, 404);
  for (const path of ['/email-verification-requests', '/password-reset-requests']) {
    assert.equal((await send('POST', path, { email })).statusCode, 202);
  }
  assert.equal((await send('POST', '/email-verifications', { token })).statusCode, 204);
  assert.equal((await send('POST', '/password-resets', reset)).statusCode, 204);
  assert.deepEqual((await send('POST', '/auth/sessions', user)).json(), session);
  assert.deepEqual((await send('GET', '/auth/sessions/current', undefined, true)).json(), session);
  assert.equal((await send('DELETE', '/auth/sessions/current', undefined, true)).statusCode, 204);
  assert.equal((await send('GET', '/auth/sessions/current')).headers['www-authenticate'], 'Bearer');
  limited = true;
  expired = true;
  fail = true;
  for (const [path, payload] of [['/email-verification-requests', { email }],
    ['/password-reset-requests', { email }], ['/auth/sessions', user]]) {
    const reply = await send('POST', path, payload);
    assert.equal(reply.statusCode, 429, path);
    assert.equal(reply.headers['retry-after'], '5');
  }
  assert.equal((await send('POST', '/email-verifications', { token })).statusCode, 410);
  assert.equal((await send('POST', '/password-resets', reset)).statusCode, 410);
  assert.equal((await send('DELETE', '/auth/sessions/current', undefined, true)).statusCode, 401);
  assert.equal((await send('POST', '/accounts', user)).statusCode, 503);
  const malformed = await app.inject({ method: 'POST', url: '/api/v1/accounts',
    headers: { 'content-type': 'application/json' }, payload: '{' });
  assert.equal(malformed.statusCode, 400);
});

test('current session returns its public view and rejects a revoked session', async () => {
  for (const revoked_at of [null, at]) {
    const db = scriptedDb(begin,
      { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
      { sql: /FROM public.identity_accounts .*FOR SHARE/, rows: [account] },
      { sql: /FROM public.identity_sessions .*FOR UPDATE/, rows: [{ expires_at: future, revoked_at }] }, commit);
    const result = await identity(db).getCurrentSession(token);
    assert.deepEqual(result, revoked_at ? { status: 'invalidSession' } : {
      status: 'current', session: { accountId: account.account_id, role: 'member', expiresAt: future.toISOString() },
    });
    db.assertDone();
  }
});

test('login issues a hashed session only for an eligible verified account', async () => {
  const hash = await hashPassword(password);
  for (const mode of ['created', 'forbidden', 'locked']) {
    let digest;
    const db = scriptedDb({ sql: /SELECT \(SELECT password_hash/, rows: [{ password_hash: hash, locked_until: null }] },
      begin, { sql: /INSERT INTO public.identity_login_windows/, rows: [{ failures: [], locked_until: mode === 'locked' ? future : null }] },
      ...(mode === 'locked' ? [] : [{ sql: /FROM public.identity_accounts.*FOR SHARE/,
        rows: [{ ...account, password_hash: hash, verified_at: mode === 'forbidden' ? null : at }] }]),
      ...(mode === 'created' ? [{ sql: /UPDATE public.identity_login_windows SET failures = '\{\}'/ },
        { sql: /INSERT INTO public.identity_sessions/, check: args => {
          digest = args[0];
          assert.deepEqual(args.slice(1, 3), [account.account_id, at]);
        } }] : []), commit);
    const result = await identity(db).createPasswordSession(email, password);
    assert.equal(result.status, mode);
    if (mode === 'created') assert.deepEqual(digest, tokenDigest(result.session.accessToken));
    db.assertDone();
  }
});

test('changePassword validates the current credential, rejects an equivalent replacement and revokes other sessions after saving', async () => {
  const hash = await hashPassword(password);
  for (const mode of ['wrongPassword', 'samePassword', 'changed', 'invalidSession']) {
    const age = mode === 'invalidSession' ? [at, future] : [at];
    const db = scriptedDb(begin,
      { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
      { sql: /FROM public.identity_accounts .*FOR NO KEY UPDATE/, rows: [account] },
      { sql: /FROM public.identity_sessions .*FOR SHARE/, rows: [{ expires_at: future, revoked_at: null }] },
      { sql: /FROM public.password_change_windows/ },
      { sql: /SELECT password_hash FROM public.identity_accounts/, rows: [{ password_hash: hash }] },
      ...(mode === 'wrongPassword' ? [{ sql: /INSERT INTO public.password_change_windows/,
        check: args => assert.deepEqual(args, [account.account_id, [at], null]) }] : []),
      ...(mode === 'changed' ? [
        { sql: /UPDATE public.identity_accounts SET password_hash/ },
        { sql: /UPDATE public.identity_sessions SET revoked_at .*token_digest <> \$3/,
          check: args => assert.deepEqual(args, [account.account_id, at, tokenDigest(token)]) },
        { sql: /DELETE FROM public.password_change_windows/ },
        { sql: /INSERT INTO public.profile_audit.*password_changed/ },
        { sql: /INSERT INTO public.password_change_mail_jobs/ },
      ] : []), commit);
    const session = createIdentityService(db, key, () => age.shift() ?? at);
    const previous = mode === 'wrongPassword' ? 'different password' : password;
    const next = mode === 'samePassword' ? password.normalize('NFC') : 'A different password';
    assert.deepEqual(await session.changePassword(token, previous, next), { status: 'allowed', value: { kind: mode } });
    db.assertDone();
  }
});

test('email receipt lookup and accepted resend preserve the privacy-preserving receipt', async () => {
  const db = scriptedDb(
    { sql: /SELECT received_at FROM public.identity_email_receipts/, rows: [{ received_at: at }] },
    begin, { sql: /INSERT INTO public.identity_resend_windows/ },
    { sql: /SELECT accepted_at FROM public.identity_resend_windows/, rows: [{ accepted_at: [] }] },
    { sql: /UPDATE public.identity_resend_windows/ },
    { sql: /FROM public.identity_accounts.*FOR UPDATE/ }, receipt, commit);
  const id = '10000000-1000-4000-8000-100000000000';
  assert.deepEqual(await identity(db).getReceipt(id), { requestId: id, receivedAt: at.toISOString(), status: 'received' });
  assert.equal((await identity(db).resend(email)).receipt.status, 'received');
  db.assertDone();
});

test('password reset requests enforce the rate limit before writing a receipt', async () => {
  const resent_at = [3, 2, 1].map(seconds => new Date(+at - seconds * 1000));
  const db = scriptedDb(begin,
    { sql: /INSERT INTO public.identity_password_reset_windows/, rows: [{ first_at: at, resent_at }] },
    { sql: /FROM public.identity_accounts.*FOR SHARE/ }, commit);
  assert.deepEqual(await identity(db).requestPasswordReset(email), { retryAfter: 897 });
  db.assertDone();
});

test('failed rollback discards the connection while preserving the original error', async () => {
  const problem = new Error('Synthetic operation failure');
  const db = scriptedDb(begin,
    { sql: /SELECT account_id FROM public.identity_sessions/, rows: [account] },
    { sql: /FROM public.identity_accounts.*FOR SHARE/, rows: [account] },
    { sql: /FROM public.identity_sessions.*FOR SHARE/, rows: [{ expires_at: future, revoked_at: null }] },
    { sql: /^ROLLBACK$/, error: new Error('Synthetic rollback failure') });
  let discarded;
  const connect = async () => ({
    ...(await db.connect()), release(value) { discarded = value; },
  });
  await assert.rejects(identity({ connect }).withSession(token, false, () => { throw problem; }), error => error === problem);
  assert.equal(discarded, true);
  db.assertDone();
});

test('email worker stops after its final delivery failure', async () => {
  const job = { event_id: 'event-1', lease_id: 'lease-1', encrypted_token: encryptToken(token, key, 'event-1'), attempts: 4 };
  const db = scriptedDb({ sql: /WITH due .*SET state = 'DEAD'/ }, { sql: /WITH candidate .*SET state = 'SENDING'/, rows: [job] },
    { sql: /SELECT account.email_normalized/, rows: [{ email_normalized: email, expires_at: future, invalidated: false }] },
    { sql: /SET state = \$3, terminal_reason/, check: args => assert.deepEqual(args, ['event-1', 'lease-1', 'DEAD', 'delivery_failed']) },
  );
  const worker = createEmailWorker(db, key, async () => { throw new Error('Synthetic delivery failure'); }, () => at);
  assert.equal(await worker.processNext(), 'dead');
  db.assertDone();
});

test('login rechecks the password when a reset changes the hash before the account lock', async () => {
  const oldHash = await hashPassword(password);
  const newHash = await hashPassword('password after reset');
  const db = scriptedDb(
    { sql: /SELECT \(SELECT password_hash/, rows: [{ password_hash: oldHash, locked_until: null }] },
    begin, { sql: /INSERT INTO public.identity_login_windows/, rows: [{ failures: [], locked_until: null }] },
    { sql: /FROM public.identity_accounts.*FOR SHARE/, rows: [{ ...account, password_hash: newHash }] },
    { sql: /UPDATE public.identity_login_windows SET failures =/, check: args => assert.deepEqual(args.slice(0, 3), [email, [at], null]) },
    commit,
  );
  assert.deepEqual(await identity(db).createPasswordSession(email, password), { status: 'invalidCredentials' });
  db.assertDone();
});

test('reset email worker closes an invalidated token without delivering it', async () => {
  const db = scriptedDb(
    { sql: /WITH due .*public.identity_password_reset_jobs/ },
    { sql: /WITH candidate .*public.identity_password_reset_jobs/,
      rows: [{ event_id: 'event-1', lease_id: 'lease-1' }] },
    { sql: /token.consumed_at IS NOT NULL OR token.revoked_at IS NOT NULL.*account.moderation_until/,
      rows: [{ invalidated: true, expires_at: future }], check: args => assert.deepEqual(args, ['event-1', 'lease-1', at]) },
    { sql: /UPDATE public.identity_password_reset_jobs SET state/, check: args =>
      assert.deepEqual(args, ['event-1', 'lease-1', 'DEAD', 'invalidated']) },
  );
  const worker = createEmailWorker(db, key, () => assert.fail('Invalidated link must not be sent'), () => at, 'passwordReset');
  assert.equal(await worker.processNext(), 'closed');
  db.assertDone();
});
