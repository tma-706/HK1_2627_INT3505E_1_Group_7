import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { configureGateway } from '../../../apps/mobile/src/shared/api/gateway.ts';

const identityApi = new URL('../../../apps/mobile/src/features/identity/identity-api.ts', import.meta.url).href;
const metroImports = registerHooks({ resolve(specifier, context, next) {
  return next(context.parentURL === identityApi && specifier === '../../shared/api/gateway' ? specifier + '.ts' : specifier, context);
} });
const { emailVerificationToken, passwordResetLink, requestPasswordReset, resetPassword } =
  await import(identityApi).finally(() => metroImports.deregister());

const token = 'a'.repeat(43);

test('UC03 accepts only reset links for the APK and reads the token from the fragment', () => {
  for (const scheme of ['campus-lost-found', 'campus-lost-found-staging']) {
    assert.deepEqual(passwordResetLink(`${scheme}://reset-password#token=${token}`), { token });
    assert.deepEqual(passwordResetLink(`${scheme}://reset-password/?token=${token}`), { token: undefined });
    assert.deepEqual(passwordResetLink(`${scheme}://reset-password#token=short`), { token: undefined });
    assert.equal(passwordResetLink(`${scheme}://verify-email#token=${token}`), undefined);
    assert.equal(emailVerificationToken(`${scheme}://verify-email#token=${token}`), token);
    assert.equal(emailVerificationToken(`${scheme}://reset-password#token=${token}`), undefined);
  }
  assert.equal(passwordResetLink(`https://example.test/reset-password#token=${token}`), undefined);
  assert.equal(passwordResetLink(`campus-lost-found://reset-password-other#token=${token}`), undefined);
});

test('UC03 Mobile uses the two existing Guest HTTPS operations and preserves their response status', async t => {
  configureGateway('https://fixture.example.test');
  const signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new Response(null, { status: url.endsWith('/password-reset-requests') ? 202 : 204 }));
  const email = { email: 'member@example.test' };
  const password = { token, newPassword: 'synthetic-new-password' };
  assert.equal((await requestPasswordReset(email, signal)).status, 202);
  assert.equal((await resetPassword(password, signal)).status, 204);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url, options] }) => ({
    url, method: options.method, body: JSON.parse(options.body), auth: options.headers.Authorization, signal: options.signal,
  })), [
    { url: 'https://fixture.example.test/api/v1/password-reset-requests', method: 'POST', body: email, auth: undefined, signal },
    { url: 'https://fixture.example.test/api/v1/password-resets', method: 'POST', body: password, auth: undefined, signal },
  ]);
});
