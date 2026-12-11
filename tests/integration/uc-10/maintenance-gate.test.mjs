// Use a disposable PostgreSQL cluster on loopback with a synthetic Core database.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request as forward } from 'node:http';
import { createServer, request } from 'node:https';
import { createRequire } from 'node:module';
import { createConnection, createServer as createSocketServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../../../', import.meta.url);
const require = createRequire(new URL('apps/core/package.json', root));
const { Client } = require('pg');
const entry = fileURLToPath(new URL('apps/core/dist/api.js', root));
const { tokenDigest } = await import(new URL('apps/core/dist/modules/identity/credentials.js', root));
const dbPort = Number(process.env.LF_CORE_GATE_TEST_PORT);
const database = 'lf_core_gate_test';
if (!Number.isInteger(dbPort) || dbPort < 1024 || dbPort > 65535 ||
    process.env.LF_CORE_GATE_TEST_ACK !== 'DISPOSABLE') {
  throw new Error('Use LF_CORE_GATE_TEST_PORT and LF_CORE_GATE_TEST_ACK=DISPOSABLE for a synthetic loopback database');
}
const cert = readFileSync(process.env.LF_CORE_GATE_TEST_CERT);
const key = readFileSync(process.env.LF_CORE_GATE_TEST_KEY);
const host = '127.0.0.1';

async function freePort() {
  const socket = createSocketServer().listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

test('Core at the same HTTPS origin blocks UC10 during maintenance and resumes on restart', { timeout: 35_000 }, async t => {
  const db = new Client({ host, port: dbPort, database, user: 'postgres', ssl: false });
  await db.connect();
  t.after(() => db.end());
  const { rows: [guard] } = await db.query(`
    SELECT current_database() AS name, current_user AS role,
           current_setting('cluster_name') AS cluster
  `);
  assert.deepEqual(guard, { name: database, role: 'postgres', cluster: 'lf_core_gate_disposable' });

  const corePort = await freePort();
  const proxy = createServer({ cert, key }, (req, res) => {
    const upstream = forward({ host, port: corePort, path: req.url, method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  }).listen(0, host);
  await once(proxy, 'listening');
  t.after(() => new Promise(resolve => proxy.close(resolve)));

  const env = {
    PORT: String(corePort), LF_CURSOR_SECRET: 'synthetic-cursor-secret',
    LF_IDENTITY_OUTBOX_KEY: 'ab'.repeat(32), LF_IDENTITY_DB_USER: 'core_identity',
    LF_IDENTITY_DB_PASSWORD: 'synthetic', PGHOST: host, PGPORT: String(dbPort),
    PGUSER: 'core_reader', PGDATABASE: database, PGPASSWORD: 'synthetic',
  };
  let core;
  async function stop() {
    if (core.exitCode !== null || core.signalCode !== null) return;
    const exited = once(core, 'exit');
    core.kill('SIGTERM');
    const [status, signal] = await exited;
    assert.deepEqual([status, signal], [0, null]);
  }
  t.after(async () => {
    if (core && core.exitCode === null && core.signalCode === null) await stop();
  });
  function call(method, path, token, body) {
    return new Promise((resolve, reject) => {
      const req = request({
        host, port: proxy.address().port, ca: cert, method, path,
        headers: {
          ...(token && { Authorization: 'Bearer ' + token }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        timeout: 3000,
      }, async res => {
        try {
          let data = '';
          for await (const chunk of res) data += chunk;
          resolve({ code: res.statusCode, headers: res.headers, data });
        } catch (error) { reject(error); }
      });
      req.on('timeout', () => req.destroy(new Error('HTTPS test request timed out')));
      req.on('error', reject);
      req.end(body);
    });
  }
  async function start(wantedStatus, overrides = {}) {
    core = spawn(process.execPath, [entry], { env: { ...env, ...overrides }, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    core.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
    for (let attempt = 0; attempt < 60; attempt++) {
      const response = await call('GET', '/ready');
      if (response.code === 200) {
        assert.deepEqual(JSON.parse(response.data), { status: wantedStatus });
        return response;
      }
      if (core.exitCode !== null) assert.fail(`Core startup exited: ${stderr}`);
      await delay(100);
    }
    assert.fail(`Core readiness timed out: ${stderr}`);
  }

  const author = randomUUID(), counterpart = randomUUID(), post = randomUUID();
  const authorToken = randomBytes(32).toString('base64url');
  const counterpartToken = randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO public.identity_accounts (account_id,email_normalized,password_hash,verified_at)
    VALUES ($1,$3,'fixture',now()), ($2,$4,'fixture',now())`,
  [author, counterpart, `${author}@example.test`, `${counterpart}@example.test`]);
  await db.query(`INSERT INTO public.identity_sessions (token_digest,account_id,issued_at,expires_at)
    VALUES ($1,$3,now(),now()+interval '8 hours'), ($2,$4,now(),now()+interval '8 hours')`,
  [tokenDigest(authorToken), tokenDigest(counterpartToken), author, counterpart]);
  await db.query(`INSERT INTO public.posts
    (post_id,type,title,description,category_id,area_id,occurred_at,published_at,status,visibility,
     custody,author_display_name,author_account_id,share_url)
    VALUES ($1,'found','Fixture post','Synthetic maintenance fixture.','uncategorized','library',
            now(),now(),'open','visible','heldByFinder','Fixture',$2,'https://localhost')`, [post, author]);
  await db.query(`INSERT INTO public.post_interactions
    (interaction_kind,interaction_id,post_id,post_type,sender_account_id,status,author_readable)
    VALUES ('claim',$1,$2,'found',$3,'approved',true)`, [randomUUID(), post, counterpart]);
  const base = `/api/v1/posts/${post}`;
  await start('ready');
  const opened = await call('POST', base + '/closures', authorToken, JSON.stringify({ reason: 'returnedViaApp' }));
  assert.equal(opened.code, 200, opened.data);
  const { requestId } = JSON.parse(opened.data).returnRequest;
  await stop();

  async function snapshot() {
    const { rows: [row] } = await db.query(`
      SELECT md5(jsonb_build_array(
        (SELECT to_jsonb(p) FROM public.posts p WHERE post_id = $1),
        (SELECT to_jsonb(r) FROM public.post_returns r WHERE request_id = $2),
        (SELECT jsonb_agg(to_jsonb(s) ORDER BY token_digest) FROM public.identity_sessions s),
        (SELECT jsonb_agg(to_jsonb(w) ORDER BY email_normalized) FROM public.identity_login_windows w)
      )::text) AS fingerprint,
      (SELECT sessions FROM pg_stat_database WHERE datname = current_database()) AS sessions
    `, [post, requestId]);
    return row;
  }
  const before = await snapshot();
  const health = await start('maintenance', {
    LF_CORE_MAINTENANCE: '1', LF_IMAGE_WORKER_ENABLED: '1',
    PGAPPNAME: 'lf-uc10-maintenance-gate',
  });
  assert.equal(health.headers['cache-control'], 'no-store');
  const head = await call('HEAD', '/ready');
  assert.equal(head.code, 200);
  assert.equal(head.data, '');
  const confirm = base + '/return-confirmations';
  const confirmation = JSON.stringify({ requestId });
  for (const [method, path, token, body] of [
    ['POST', confirm, counterpartToken, confirmation],
    ['POST', '/api/v1/auth/sessions', undefined, '{invalid'],
    ['OPTIONS', '/api/v1/me/notifications'],
    ['PATCH', '/api/v1/me/profile', authorToken, '{}'],
    ['DELETE', '/api/v1/auth/sessions/current', authorToken],
    ['GET', '/api/v1/me/notifications', authorToken],
    ['GET', '/ready/'],
    ['GET', '/ready?test=1'],
    ['GET', '/%72eady'],
    ['POST', '/ready'],
    ['HEAD', '/api/v1/me/notifications', authorToken],
  ]) {
    const response = await call(method, path, token, body);
    assert.equal(response.code, 503, `${method} ${path}`);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['content-type'], 'application/problem+json');
    if (method === 'HEAD') assert.equal(response.data, '');
    else assert.deepEqual(JSON.parse(response.data), {
      type: 'urn:campus-lost-found:problem:service-unavailable',
      title: 'Dịch vụ hoặc phụ thuộc tạm thời không khả dụng.',
      status: 503, code: 'SERVICE_UNAVAILABLE',
    });
  }
  const upload = await new Promise((resolve, reject) => {
    const req = forward({
      host, port: corePort, method: 'POST', path: '/api/v1/uploads',
      headers: { Expect: '100-continue', 'Content-Length': '2000000' }, timeout: 3000,
    }, res => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('continue', () => req.destroy(new Error('Maintenance asked for the upload body')));
    req.on('timeout', () => req.destroy(new Error('Upload preflight timed out')));
    req.on('error', reject);
    req.flushHeaders();
  });
  assert.equal(upload, 503);

  const tunnel = createConnection(corePort, host);
  tunnel.setTimeout(3000, () => tunnel.destroy(new Error('CONNECT preflight timed out')));
  await once(tunnel, 'connect');
  tunnel.write('CONNECT example.invalid:443 HTTP/1.1\r\nHost: example.invalid:443\r\n\r\n');
  let refused = '';
  for await (const chunk of tunnel) refused += chunk.toString('utf8');
  const [headers, content] = refused.split('\r\n\r\n');
  assert.match(headers, /^HTTP\/1\.1 503 Service Unavailable\r\n/);
  assert.match(headers, /\r\nCache-Control: no-store\r\n/);
  assert.match(headers, /\r\nContent-Type: application\/problem\+json\r\n/);
  assert.equal(JSON.parse(content).code, 'SERVICE_UNAVAILABLE');
  t.diagnostic('Direct listener rejected CONNECT and Expect: 100-continue with 503 before accepting a tunnel or upload.');
  await stop();
  assert.deepEqual(await snapshot(), before);
  t.diagnostic('Normal UC10 write succeeded. The gate blocked the full HTTPS request matrix without changing data or opening a database session.');

  await start('maintenance', { LF_CORE_MAINTENANCE: '1', PGPORT: String(await freePort()), LF_CURSOR_SECRET: '' });
  await stop();
  const invalid = spawnSync(process.execPath, [entry], { env: { ...env, LF_CORE_MAINTENANCE: 'true' }, encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /LF_CORE_MAINTENANCE must be 0 or 1/);
  await start('ready', { LF_CORE_MAINTENANCE: '0' });
  const completed = await call('POST', confirm, counterpartToken, confirmation);
  assert.equal(completed.code, 200, completed.data);
  assert.equal(JSON.parse(completed.data).status, 'returned');
  t.diagnostic('Readiness survived an unavailable database in gate mode, invalid configuration failed startup, and reopening allowed the same UC10 confirmation.');
});
