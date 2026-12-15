import { record } from '../../security/results.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const host = '127.0.0.1';
const socket = createServer().listen(0, host);
await once(socket, 'listening');
const { port } = socket.address();
await new Promise(resolve => socket.close(resolve));
const api = spawn(process.execPath, ['apps/core/dist/api.js'], {
  env: {
    PGHOST: host, PGPORT: process.env.LF_MATCH_TEST_PGPORT, PGDATABASE: 'matching_test',
    PGUSER: 'core_reader', PGPASSWORD: 'test-reader', LF_IDENTITY_DB_PASSWORD: 'test-identity',
    LF_HTTP_HOST: host, PORT: String(port), LF_CURSOR_SECRET: randomBytes(32).toString('hex'),
    LF_IDENTITY_OUTBOX_KEY: randomBytes(32).toString('hex'),
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const stopped = once(api, 'exit');
try {
  let response;
  for (let i = 0; i < 100 && api.exitCode === null; i++) {
    response = await fetch('http://' + host + ':' + port + '/ready', { signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (response) break;
    await delay(100);
  }
  assert.equal(response?.status, Number(process.argv[2]));
  if (response.status===503) {
    assert.deepEqual(await response.json(),{status:'unavailable'});
    record('ready-minimal');
  }
  console.log('PASS /ready HTTP', response.status);
} finally {
  api.kill('SIGTERM');
  await stopped;
}
