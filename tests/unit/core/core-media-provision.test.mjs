import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const { S3Client } = requireCore('@aws-sdk/client-s3');

// Isolate this module evaluation from the successful provisioning test.
test('media provisioning stops retrying after the thirtieth failed readiness check', async t => {
  const config = {
    LF_S3_BUCKET: 'fixture-media', LF_S3_ENDPOINT: 'http://127.0.0.1:9999',
    LF_S3_ADMIN_ACCESS_KEY: 'fixture-access-key', LF_S3_ADMIN_SECRET_KEY: 'fixture-secret-key',
  };
  const previous = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, config);
  const timerStub = 'data:text/javascript,' + encodeURIComponent(
    'export async function setTimeout(ms) { if (ms !== 1000) throw Error("Unexpected retry delay"); }',
  );
  const hook = registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === 'node:timers/promises' && context.parentURL?.endsWith('provision.js')) {
      return { url: timerStub, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  } });
  t.after(() => hook.deregister());
  const failure = new Error('Synthetic provisioning outage');
  const send = t.mock.method(S3Client.prototype, 'send', async () => { throw failure; });
  await assert.rejects(import('../../../apps/core/dist/modules/media/provision.js'), error => error === failure);
  assert.equal(send.mock.callCount(), 30);
});
