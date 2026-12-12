import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { hashPassword } from '../../../apps/core/dist/modules/identity/credentials.js';
import { createGoogleIdentity, googleTokenVerifier } from '../../../apps/core/dist/modules/identity/google.js';
import { registerGoogleRoutes } from '../../../apps/core/dist/modules/identity/google-routes.js';
import { registerIdentityRoutes } from '../../../apps/core/dist/modules/identity/routes.js';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';

const require = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const Fastify = require('fastify');
const { Pool } = require('pg');
const { OAuth2Client } = require('google-auth-library');
const database = process.env.LF_GOOGLE_TEST_DATABASE_URL;
const audience = 'lost-found-integration.apps.googleusercontent.com';
const keyId = 'local-test-key';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(claims) {
  const signed = encode({ alg: 'RS256', typ: 'JWT', kid: keyId }) + '.' + encode(claims);
  return signed + '.' + sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url');
}

test('Google UC01, UC02 and UC04 through HTTP and a migrated database', { skip: !database }, async t => {
  t.mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync',
    async () => ({ certs: { [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) } }));
  const db = new Pool({ connectionString: database, max: 6 });
  const outbox = randomBytes(32);
  const identity = createIdentityService(db, outbox);
  const app = Fastify();
  app.register(scope => registerIdentityRoutes(scope, identity));
  app.register(scope => registerGoogleRoutes(scope, createGoogleIdentity(db, identity, outbox, googleTokenVerifier(audience))));
  t.after(async () => { await app.close(); await db.end(); });

  const req = (method, path, payload, session) => app.inject({
    method, url: '/api/v1/' + path, payload,
    headers: session ? { authorization: 'Bearer ' + session } : {},
  });

  function claims(nonce, subject, email, override) {
    const iat = Math.floor(Date.now() / 1000);
    return { iss: 'https://accounts.google.com', aud: audience, iat, exp: iat + 600,
      nonce, sub: subject, email, email_verified: true, ...override };
  }

  async function googleCredential(purpose, subject, email, session, overrides) {
    const response = await req('POST', session ? 'me/google/challenges' : 'auth/google/challenges',
      session ? undefined : { purpose }, session);
    assert.equal(response.statusCode, 200, response.body);
    const { challenge, nonce } = response.json();
    return { challenge, idToken: token(claims(nonce, subject, email, overrides)) };
  }

  const password = 'local test password 27';
  const subject = randomUUID();
  const email = `${randomUUID()}@gmail.com`;
  const googleLogin = () => googleCredential('login', subject, email);
  const count = async () => Number((await db.query(
    'SELECT count(*) FROM public.identity_accounts WHERE email_normalized=$1', [email])).rows[0].count);

  const wrongAudience = await googleCredential('register', subject, email, undefined, { aud: 'different-audience' });
  assert.equal((await req('POST', 'accounts/google/preview', wrongAudience)).statusCode, 401);
  const wrongNonce = await googleCredential('register', subject, email, undefined, { nonce: randomBytes(32).toString('base64url') });
  assert.equal((await req('POST', 'accounts/google/preview', wrongNonce)).statusCode, 400);
  const outsider = await googleCredential('register', randomUUID(), 'outside@example.test');
  assert.equal((await req('POST', 'accounts/google/preview', outsider)).json().code, 'GOOGLE_EMAIL_NOT_ELIGIBLE');
  assert.equal((await req('POST', 'auth/google/sessions', await googleLogin())).json().code, 'GOOGLE_NOT_LINKED');

  const first = await googleCredential('register', subject, email);
  const preview = await req('POST', 'accounts/google/preview', first);
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(preview.headers['cache-control'], 'no-store');
  assert.equal(await count(), 0);
  assert.equal((await req('POST', 'accounts/google/preview', first)).statusCode, 400);
  const confirmation = preview.json().confirmation;
  const creation = await Promise.all([req('POST', 'accounts/google', { confirmation }), req('POST', 'accounts/google', { confirmation })]);
  assert.deepEqual(creation.map(response => response.statusCode).sort(), [201, 400]);
  const registered = creation.find(response => response.statusCode === 201).json();
  assert.equal(await count(), 1);

  const auth = await req('POST', 'auth/google/sessions', await googleLogin());
  assert.equal(auth.statusCode, 200, auth.body);
  assert.equal(auth.json().accountId, registered.accountId);
  assert.equal((await req('POST', 'auth/sessions', { email, password })).statusCode, 401);
  assert.equal((await req('POST', 'password-reset-requests', { email })).statusCode, 202);
  const jobs = await db.query('SELECT count(*) FROM public.identity_password_reset_tokens WHERE account_id = $1', [registered.accountId]);
  assert.equal(jobs.rows[0].count, '0');
  assert.equal((await req('DELETE', 'me/google', { currentPassword: password }, registered.accessToken)).json().code,
    'GOOGLE_PASSWORD_REQUIRED');

  const racingSubject = randomUUID();
  const racingEmails = [`${randomUUID()}@gmail.com`, `${randomUUID()}@gmail.com`];
  const competing = await Promise.all(racingEmails.map(async address => {
    const result = await req('POST', 'accounts/google/preview', await googleCredential('register', racingSubject, address));
    assert.equal(result.statusCode, 200, result.body);
    return result.json().confirmation;
  }));
  const competingResults = await Promise.all(competing.map(grant => req('POST', 'accounts/google', { confirmation: grant })));
  assert.deepEqual(competingResults.map(result => result.statusCode).sort(), [201, 409]);
  const losingGrant = competing[competingResults.findIndex(result => result.statusCode === 409)];
  assert.equal((await req('POST', 'accounts/google', { confirmation: losingGrant })).statusCode, 400);
  const racingAccounts = (await db.query('SELECT count(*) FROM public.identity_accounts WHERE email_normalized = ANY($1)',
    [racingEmails])).rows[0].count;
  assert.equal(racingAccounts, '1');

  const oldEmail = `${randomUUID()}@gmail.com`;
  const oldMember = randomUUID();
  await db.query(`INSERT INTO public.identity_accounts (account_id, email_normalized, verified_at, password_hash)
    VALUES ($1, $2, now(), $3)`, [oldMember, oldEmail, await hashPassword(password)]);
  const passwordResult = await req('POST', 'auth/sessions', { email: oldEmail, password });
  assert.equal(passwordResult.statusCode, 200, passwordResult.body);
  const oldSession = passwordResult.json().accessToken;
  const siblingSession = (await req('POST', 'auth/sessions', { email: oldEmail, password })).json().accessToken;
  const linkedSubject = randomUUID();
  const pending = await req('POST', 'accounts/google/preview', await googleCredential('register', linkedSubject, oldEmail));
  assert.equal(pending.statusCode, 200, pending.body);
  const collision = await req('POST', 'accounts/google', { confirmation: pending.json().confirmation });
  assert.equal(collision.json().code, 'GOOGLE_REGISTRATION_UNAVAILABLE');
  const input = { ...await googleCredential('link', linkedSubject, oldEmail, oldSession), email: oldEmail, currentPassword: password };
  assert.equal((await req('POST', 'me/google', input, siblingSession)).statusCode, 400);
  assert.equal((await req('POST', 'me/google', { ...input, currentPassword: 'wrong password' }, oldSession)).json().code,
    'INVALID_CURRENT_PASSWORD');
  assert.equal((await req('POST', 'me/google', input, oldSession)).statusCode, 204);
  assert.equal((await req('POST', 'me/google', input, oldSession)).statusCode, 400);
  const linkLogin = () => googleCredential('login', linkedSubject, oldEmail);
  const linkSession = (await req('POST', 'auth/google/sessions', await linkLogin())).json();
  assert.equal(linkSession.accountId, oldMember);

  const racingLogin = await linkLogin();
  const [unlink, raced] = await Promise.all([
    req('DELETE', 'me/google', { currentPassword: password }, linkSession.accessToken),
    req('POST', 'auth/google/sessions', racingLogin),
  ]);
  assert.equal(unlink.statusCode, 200, unlink.body);
  assert.equal(unlink.json().sessionEnded, true);
  assert.equal((await req('GET', 'auth/sessions/current', undefined, linkSession.accessToken)).statusCode, 401);
  assert.equal((await req('GET', 'auth/sessions/current', undefined, oldSession)).statusCode, 200);
  if (raced.statusCode === 200) {
    assert.equal((await req('GET', 'auth/sessions/current', undefined, raced.json().accessToken)).statusCode, 401);
  } else {
    assert.equal(raced.json().code, 'GOOGLE_NOT_LINKED');
  }
  assert.deepEqual((await req('GET', 'me/google', undefined, oldSession)).json(), { linked: false, hasPassword: true });
});
