import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { observeResponses } from '../../security/integration/responses.mjs';
import { record } from '../../security/results.mjs';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { emailCodeDigest, hashPassword } from '../../../apps/core/dist/modules/identity/credentials.js';
import { registerProfile } from '../../../apps/core/dist/modules/profile/routes.js';
import { createGoogleIdentity, googleTokenVerifier } from '../../../apps/core/dist/modules/identity/google.js';
import { registerGoogleRoutes } from '../../../apps/core/dist/modules/identity/google-routes.js';
import { registerIdentityRoutes } from '../../../apps/core/dist/modules/identity/routes.js';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';

const require = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const Fastify = require('fastify');
const { Pool } = require('pg');
const { Gaxios } = require('gaxios');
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
  const destinations = [];
  t.mock.method(Gaxios.prototype, 'request', async options => {
    destinations.push(String(options.url));
    return {headers:new Headers(),data:{[keyId]: publicKey.export({type:'spki',format:'pem'})}};
  });
  const db = new Pool({ connectionString: database, max: 6 });
  const outbox = randomBytes(32);
  const identity = createIdentityService(db, outbox);
  const app = Fastify();
  registerSecurityHeaders(app);
  observeResponses(app, 'google');
  app.register(scope => registerIdentityRoutes(scope, identity));
  app.register(scope => registerGoogleRoutes(scope, createGoogleIdentity(db, outbox, googleTokenVerifier(audience))));
  app.register(scope => registerProfile(scope, identity, 'https://core.example.test'));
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

  async function googleCredential(subject, email, overrides) {
    const response = await req('POST', 'auth/google/challenges');
    assert.equal(response.statusCode, 200, response.body);
    const { challenge, nonce } = response.json();
    return { challenge, idToken: token(claims(nonce, subject, email, overrides)) };
  }

  const pair = await Promise.all([req('POST','auth/google/challenges'),req('POST','auth/google/challenges')]);
  const values = pair.flatMap(response=>{
    assert.equal(response.statusCode,200);
    const {nonce,challenge} = response.json();
    assert.ok([nonce,challenge].every(value=>/^[a-zA-Z0-9_-]{43}$/.test(value)));
    return [nonce,challenge];
  });
  assert.equal(new Set(values).size,4);
  record('challenge-distinct');
  const password = 'local test password 28';
  const subject = randomUUID();
  const email = `${randomUUID()}@gmail.com`;
  const googleExchange = async (id, address, overrides) =>
    req('POST', 'auth/google/continue', await googleCredential(id, address, overrides));

  assert.equal((await googleExchange(subject, email, { aud: 'different-audience' })).statusCode, 401);
  record('google-aud');
  assert.equal((await googleExchange(subject, email, { nonce: randomBytes(32).toString('base64url') })).statusCode, 400);
  const outsider = await googleExchange(randomUUID(), 'outside@example.test');
  assert.equal(outsider.json().code, 'GOOGLE_EMAIL_NOT_ELIGIBLE');

  const passwordAccount = randomUUID();
  await db.query(`INSERT INTO public.identity_accounts (account_id, email_normalized, verified_at, password_hash)
    VALUES ($1, $2, now(), $3)`, [passwordAccount, email, await hashPassword(password)]);
  const passwordLogin = await req('POST', 'auth/sessions', { email, password });
  assert.equal(passwordLogin.statusCode, 200, passwordLogin.body);
  assert.equal(passwordLogin.json().accountId, passwordAccount);

  const selected = await googleCredential(subject, email);
  const preview = await req('POST', 'auth/google/continue', selected);
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(preview.headers['cache-control'], 'no-store');
  assert.equal(preview.json().status, 'confirmationRequired');
  assert.equal(preview.json().email, email);
  assert.equal((await req('POST', 'auth/google/continue', selected)).statusCode, 400);
  record('google-once');
  const confirmation = preview.json().confirmation;
  const creation = await Promise.all([req('POST', 'accounts/google', { confirmation }), req('POST', 'accounts/google', { confirmation })]);
  assert.deepEqual(creation.map(response => response.statusCode).sort(), [201, 400]);
  const registered = creation.find(response => response.statusCode === 201).json();
  assert.notEqual(registered.accountId, passwordAccount);

  const loginAgain = await googleExchange(subject, email);
  assert.equal(loginAgain.statusCode, 200, loginAgain.body);
  assert.equal(loginAgain.json().status, 'signedIn');
  assert.equal(loginAgain.json().session.accountId, registered.accountId);
  const passwordProfile = (await req('GET', 'me/profile', undefined, passwordLogin.json().accessToken)).json();
  const googleProfile = (await req('GET', 'me/profile', undefined, registered.accessToken)).json();
  assert.equal(passwordProfile.email, googleProfile.email);
  assert.equal(passwordProfile.hasPassword, true);
  assert.equal(googleProfile.hasPassword, false);
  record('profile');
  assert.equal((await req('GET', 'me/google', undefined, registered.accessToken)).statusCode, 404);

  const updated = await req('PATCH','me/profile',{displayName:'Demo Member'},registered.accessToken);
  assert.equal(updated.statusCode,200);
  assert.deepEqual(updated.json(),{...googleProfile,displayName:'Demo Member'});
  assert.deepEqual((await req('GET','me/profile',undefined,passwordLogin.json().accessToken)).json(),passwordProfile);
  const passwordAgain = await req('POST', 'auth/sessions', { email, password });
  assert.equal(passwordAgain.json().accountId, passwordAccount);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const failed = await req('POST', 'auth/sessions', { email, password: 'wrong password' });
    assert.equal(failed.statusCode, attempt === 5 ? 429 : 401);
  }
  assert.equal((await googleExchange(subject, email)).json().session.accountId, registered.accountId);
  const reset = await req('POST', 'password-reset-requests', { email });
  assert.equal(reset.statusCode, 202, reset.body);
  const targets = await db.query(`SELECT account_id FROM public.identity_password_reset_tokens
    WHERE account_id = ANY($1::uuid[])`, [[passwordAccount, registered.accountId]]);
  assert.deepEqual(targets.rows.map(row => row.account_id), [passwordAccount]);

  const racingSubject = randomUUID();
  record('password-limit');
  const secondEmail = `${randomUUID()}@gmail.com`;
  const previews = await Promise.all([googleExchange(racingSubject, secondEmail), googleExchange(racingSubject, secondEmail)]);
  assert.ok(previews.every(result => result.json().status === 'confirmationRequired'));
  const both = await Promise.all(previews.map(result => req('POST', 'accounts/google', { confirmation: result.json().confirmation })));
  assert.deepEqual(both.map(result => result.statusCode).sort(), [201, 409]);
  record('google-race');
  assert.ok(destinations.length>0);
  assert.deepEqual([...new Set(destinations)],['https://www.googleapis.com/oauth2/v1/certs']);
  record('google-certs');
  const rejected = previews[both.findIndex(result => result.statusCode === 409)].json().confirmation;
  assert.equal((await req('POST', 'accounts/google', { confirmation: rejected })).statusCode, 400);

  const passwordAfterGoogle = await req('POST', 'accounts', { email: secondEmail, password });
  assert.equal(passwordAfterGoogle.statusCode, 202, passwordAfterGoogle.body);
  assert.equal((await req('POST', 'accounts', { email: secondEmail, password })).statusCode, 202);
  const namespaceCounts = await db.query(`SELECT count(*) FILTER (WHERE password_hash IS NULL)::int AS google_count,
    count(*) FILTER (WHERE password_hash IS NOT NULL)::int AS password_count FROM public.identity_accounts
    WHERE email_normalized = $1`, [secondEmail]);
  assert.deepEqual(namespaceCounts.rows[0], { google_count: 1, password_count: 1 });
  const registeredPassword = (await db.query(`SELECT account_id FROM public.identity_accounts
    WHERE email_normalized = $1 AND password_hash IS NOT NULL`, [secondEmail])).rows[0].account_id;
  const code = '413586';
  await db.query(`UPDATE public.identity_verification_tokens SET otp_digest = NULL WHERE account_id = $1`,
    [registeredPassword]);
  await db.query(`INSERT INTO public.identity_verification_tokens
    (account_id, token_digest, otp_digest, issued_at, expires_at) VALUES ($1, $2, $3, now(), now() + interval '15 minutes')`,
  [registeredPassword, randomBytes(32), emailCodeDigest(outbox, 'verification', registeredPassword, code)]);
  const verified = await req('POST', 'email-verifications', { email: secondEmail, code });
  assert.equal(verified.statusCode, 204, verified.body);
  const verifiedLogin = await req('POST', 'auth/sessions', { email: secondEmail, password });
  assert.equal(verifiedLogin.statusCode, 200, verifiedLogin.body);
  assert.equal(verifiedLogin.json().accountId, registeredPassword);
  const change = await req('PUT','me/password',{currentPassword:password,newPassword:'New local fixture password'},verifiedLogin.json().accessToken);
  assert.equal(change.statusCode,204);

});
