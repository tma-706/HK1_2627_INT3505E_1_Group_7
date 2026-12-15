import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { observeResponses } from '../../security/integration/responses.mjs';
import { record } from '../../security/results.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import Fastify from '../../../apps/core/node_modules/fastify/fastify.js';
import pg from '../../../apps/core/node_modules/pg/lib/index.js';
import { loadOutboxKey } from '../../../apps/core/dist/modules/identity/credentials.js';
import { createEmailWorker } from '../../../apps/core/dist/modules/identity/email-jobs.js';
import { registerPasswordResetPage } from '../../../apps/core/dist/modules/identity/reset-page.js';
import { registerIdentityRoutes } from '../../../apps/core/dist/modules/identity/routes.js';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';

const database = process.env.LF_IDENTITY_OTP_TEST_DB;
const password = 'Initial fixture password';
const newPassword = 'Replaced fixture password';
const minute = 60_000;

test('Identity OTP with PostgreSQL and the Worker', { skip: !database }, async t => {
  const db = new pg.Pool({ database });
  const workerDb = new pg.Pool({
    database, user: process.env.LF_IDENTITY_OTP_WORKER_USER, password: process.env.LF_IDENTITY_OTP_WORKER_PASSWORD,
  });
  const key = loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY);
  let time = Date.now();
  const clock = () => new Date(time);
  const inbox = [];
  const deliver = async message => { inbox.push(message); };
  const verifyWorker = createEmailWorker(workerDb, key, deliver, clock);
  const resetWorker = createEmailWorker(workerDb, key, deliver, clock, 'passwordReset');
  const app = Fastify();
  registerSecurityHeaders(app);
  observeResponses(app, 'otp');
  t.after(async () => { await app.close(); await Promise.all([db.end(), workerDb.end()]); });
  await registerIdentityRoutes(app, createIdentityService(db, key, clock));
  registerPasswordResetPage(app, Array(32).fill('A2').join(':'));

  const post = (path, payload) => app.inject({ method: 'POST', url: '/api/v1/' + path, payload });
  const expect = async (request, status) => {
    const response = await request;
    assert.equal(response.statusCode, status);
    return response;
  };
  const address = () => `otp-fixture-${randomUUID()}@example.test`;
  async function delivered(worker, email) {
    for (let attempt = 0; attempt < 20; attempt++) {
      await worker.processNext();
      const mail = inbox.splice(0).find(message => message.email === email);
      if (mail) {
        assert.match(mail.code, /^[0-9]{6}$/);
        assert.match(mail.token, /^[A-Za-z0-9_-]{43}$/);
        return mail;
      }
    }
    assert.fail('Worker did not deliver the fixture email');
  }

  async function register(email) {
    const receipt = (await expect(post('accounts', { email, password }), 202)).json();
    assert.equal(receipt.status, 'received');
    assert.deepEqual(Object.keys(receipt).sort(), ['receivedAt', 'requestId', 'status']);
    return delivered(verifyWorker, email);
  }

  await t.test('registration rejects superseded and replayed OTPs, preserves the duplicate receipt', async () => {
    const email = address();
    const original = await register(email);
    await expect(post('accounts', { email: email.toUpperCase(), password: newPassword }), 202);
    const pending = await expect(post('auth/sessions', { email, password }), 403);
    assert.equal(pending.json().code, 'EMAIL_VERIFICATION_REQUIRED');
    record('registration-gate');
    await expect(post('auth/sessions', { email, password: newPassword }), 401);
    await expect(post('email-verification-requests', { email }), 202);
    const latest = await delivered(verifyWorker, email);
    assert.notEqual(latest.code, original.code);
    await expect(post('email-verifications', { email, code: original.code }), 400);
    await expect(post('email-verifications', { email: email.toUpperCase(), code: latest.code }), 204);
    await expect(post('email-verifications', { email, code: latest.code }), 400);
    await expect(post('email-verifications', { token: latest.token }), 410);
    await expect(post('auth/sessions', { email, password: newPassword }), 401);
    record('verify');
    const login = await expect(post('auth/sessions', { email, password }), 200);
    const headers = {Authorization: 'Bearer ' + login.json().accessToken};
    const url = '/api/v1/auth/sessions/current';
    await expect(app.inject({url,headers}), 200);
    await expect(app.inject({url,headers,method:'DELETE'}), 204);
    await expect(app.inject({url,headers}), 401);
    record('logout');
  });

  await t.test('wrong OTPs share a limit across resends, including with concurrent attempts', async () => {
    const email = address();
    const mail = await register(email);
    const wrong = mail.code === '000000' ? '000001' : '000000';
    const guesses = await Promise.all(Array.from({ length: 4 }, () => post('email-verifications', { email, code: wrong })));
    assert.deepEqual(guesses.map(response => response.statusCode), [400, 400, 400, 400]);
    await expect(post('email-verification-requests', { email }), 202);
    const latest = await delivered(verifyWorker, email);
    const response = await expect(post('email-verifications', { email, code: mail.code }), 429);
    assert.equal(response.headers['retry-after'], '900');
    time += minute;
    const blocked = await expect(post('email-verifications', { email, code: latest.code }), 429);
    assert.equal(blocked.headers['retry-after'], '840');
    record('otp-limit');
    time += 14 * minute;
    await expect(post('email-verifications', { email, code: latest.code }), 400);
    await expect(post('email-verification-requests', { email }), 202);
    const fresh = await delivered(verifyWorker, email);
    await expect(post('email-verifications', { email, code: fresh.code }), 204);
  });

  await t.test('reset link and OTP compete atomically and a reset revokes the previous session', async () => {
    const email = address();
    const verification = await register(email);
    await expect(post('email-verifications', { token: verification.token }), 204);
    const session = (await expect(post('auth/sessions', { email, password }), 200)).json();
    await expect(post('password-reset-requests', { email }), 202);
    const mail = await delivered(resetWorker, email);
    const page = await expect(app.inject('/account/reset-password'), 200);
    assert.equal(page.headers['referrer-policy'], 'no-referrer');
    assert.equal(page.headers['cache-control'], 'no-store');
    record('reset-page');
    const links = (await expect(app.inject('/.well-known/assetlinks.json'), 200)).json();
    assert.equal(links[0].target.package_name, 'vn.campus.lostfound.staging');
    const [link, code] = await Promise.all([
      post('password-resets', { token: mail.token, newPassword }),
      post('password-resets', { email, code: mail.code, newPassword }),
    ]);
    assert.ok((link.statusCode === 204 && code.statusCode === 400)
      || (link.statusCode === 410 && code.statusCode === 204));
    await expect(app.inject({ url: '/api/v1/auth/sessions/current',
      headers: { Authorization: `Bearer ${session.accessToken}` } }), 401);
    record('reset-session');
    await expect(post('auth/sessions', { email, password: newPassword }), 200);
    await expect(post('auth/sessions', { email, password }), 401);

    await expect(post('password-reset-requests', { email }), 202);
    const expires = await delivered(resetWorker, email);
    time += 30 * minute;
    await expect(post('password-resets', { email, code: expires.code, newPassword: password }), 400);
    await expect(post('password-resets', { token: expires.token, newPassword: password }), 410);
    record('reset');
    await expect(post('auth/sessions', { email, password: newPassword }), 200);
  });

  await t.test('confirmation consumes the OTP, preserves the session and issues a ten-minute grant', async () => {
    const email = address();
    const verification = await register(email);
    await expect(post('email-verifications', { email, code: verification.code }), 204);
    const session = (await expect(post('auth/sessions', { email, password }), 200)).json();
    const current = () => app.inject({ url: '/api/v1/auth/sessions/current',
      headers: { Authorization: `Bearer ${session.accessToken}` } });
    await expect(post('password-reset-requests', { email }), 202);
    const { code } = await delivered(resetWorker, email);
    const results = await Promise.all(Array.from({ length: 2 }, () =>
      post('password-reset-verifications', { email, code })));
    assert.deepEqual(results.map(result => result.statusCode).sort(), [200, 400]);
    const grant = results.find(result => result.statusCode === 200);
    assert.equal(grant.headers['cache-control'], 'no-store');
    const { token } = grant.json();
    await expect(current(), 200);
    time += 10 * minute;
    await expect(post('password-resets', { token, newPassword }), 410);
    record('grant');
    await expect(current(), 200);
    await expect(post('password-reset-requests', { email }), 202);
    const next = await delivered(resetWorker, email);
    const confirmation = await expect(post('password-reset-verifications', { email, code: next.code }), 200);
    await expect(post('password-resets', { token: confirmation.json().token, newPassword }), 204);
    await expect(post('password-resets', { token: confirmation.json().token, newPassword }), 410);
    await expect(current(), 401);
    await expect(post('auth/sessions', { email, password: newPassword }), 200);
  });

  await t.test('submission limits cap delivered mail and receipts grant no sessions', async () => {
    const email = address();
    const accepted = await expect(post('accounts',{email,password}),202);
    const receipt = accepted.json();
    const statusPath = '/api/v1/email-request-status/';
    const view = await expect(app.inject(statusPath+receipt.requestId),200);
    assert.deepEqual(view.json(),receipt);
    await expect(app.inject(statusPath+randomUUID()),404);
    record('receipt-bound');
    await delivered(verifyWorker,email);
    await expect(post('accounts',{email,password}),202);
    assert.equal(await verifyWorker.processNext(),'idle');
    record('signup-delivery');
    let latest;
    for (let i=0;i<3;i++) {
      const resend = await expect(post('email-verification-requests',{email}),202);
      assert.deepEqual(Object.keys(resend.json()).sort(),['receivedAt','requestId','status']);
      latest = await delivered(verifyWorker,email);
    }
    await expect(post('email-verification-requests',{email}),429);
    assert.equal(await verifyWorker.processNext(),'idle');
    record('verification-delivery');
    await expect(post('auth/sessions',{email,password}),403);
    await expect(post('email-verifications',{email,code:latest.code}),204);
    await expect(post('auth/sessions',{email,password}),200);
    record('resend-gate');
    const unknown = address();
    const missing = await expect(post('password-reset-requests',{email:unknown}),202);
    assert.equal(await resetWorker.processNext(),'idle');
    for (let i=0;i<4;i++) {
      const reset = await expect(post('password-reset-requests',{email}),202);
      assert.deepEqual(Object.keys(reset.json()).sort(),Object.keys(missing.json()).sort());
      assert.equal(reset.json().status,'received');
      await delivered(resetWorker,email);
    }
    record('reset-recipient');
    await expect(post('password-reset-requests',{email}),429);
    assert.equal(await resetWorker.processNext(),'idle');
    record('reset-delivery');
    time += 16 * minute;
    await expect(post('password-reset-requests',{email}),202);
    await delivered(resetWorker,email);
  });
});
