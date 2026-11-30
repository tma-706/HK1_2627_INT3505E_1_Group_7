import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = new URL(process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443');
const mailbox = new URL(process.env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025');
for (const [url, protocol] of [[gateway, 'https:'], [mailbox, 'http:']]) {
  if (url.protocol !== protocol || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.href !== `${url.origin}/`) throw new Error('Use a local origin for each service');
}

const [mode, output] = process.argv.slice(2);
if (!['smoke', 'baseline'].includes(mode) || !output) {
  throw new Error('Usage: node baseline.mjs <smoke|baseline> <new-results-directory>');
}
const profile = { warmup: mode === 'smoke' ? 0 : 5, samples: mode === 'smoke' ? 1 : 60,
  concurrentJourneys: 1, mailboxPollMs: 50, mailboxTimeoutMs: 30_000, requestTimeoutMs: 20_000 };
await mkdir(output, { recursive: true });
const runId = randomUUID();
const password = randomUUID();
const rows = [];

async function read(row, service, path, expectedStatus, body, signal) {
  const origin = service === 'api' ? gateway : mailbox;
  row[`${service}Requests`]++;
  delete row.httpStatus;
  const timeout = AbortSignal.timeout(profile.requestTimeoutMs);
  const response = await fetch(new URL(path, origin), {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  row.httpStatus = response.status;
  const payload = await response.text();
  const receivedAt = performance.now();
  if (response.status !== expectedStatus) throw new Error('unexpected_http_status');
  return { receivedAt, headers: response.headers, data: payload ? JSON.parse(payload) : null };
}

async function findMessage(row, email) {
  const deadline = AbortSignal.timeout(profile.mailboxTimeoutMs);
  while (true) {
    const { data, receivedAt } = await read(row, 'mailbox', '/api/v1/messages?limit=50', 200, undefined, deadline);
    const message = data.messages?.find(entry => entry.To.some(recipient => recipient.Address === email));
    if (message) return { id: message.ID, receivedAt };
    await delay(profile.mailboxPollMs, undefined, { signal: deadline });
  }
}

async function journey(row) {
  const credentials = { email: `perf-${runId}-${row.index}@example.test`, password };
  row.stage = 'register';
  const start = performance.now();
  const receipt = await read(row, 'api', '/api/v1/accounts', 202, credentials);
  if (receipt.data?.status !== 'received' || !receipt.data.requestId
    || receipt.headers.get('location') !== `/api/v1/email-request-status/${receipt.data.requestId}`) {
    throw new Error('invalid_receipt');
  }
  row.registerMs = receipt.receivedAt - start;

  row.stage = 'mailbox_list';
  const message = await findMessage(row, credentials.email);
  row.mailboxMs = message.receivedAt - start;
  row.after202Ms = message.receivedAt - receipt.receivedAt;
  row.stage = 'mailbox_message';
  const { data } = await read(row, 'mailbox', `/api/v1/message/${encodeURIComponent(message.id)}`, 200);
  const token = data?.Text?.match(/#token=([a-zA-Z0-9_-]{43})(?:\s|$)/)?.[1];
  if (!token) throw new Error('verification_token_missing');

  row.stage = 'verify';
  await read(row, 'api', '/api/v1/email-verifications', 204, { token });

  row.stage = 'login';
  const loginStart = performance.now();
  const session = await read(row, 'api', '/api/v1/auth/sessions', 200, credentials);
  if (session.data?.role !== 'member' || session.data.tokenType !== 'Bearer'
    || !session.data.accountId || !/^[\w-]{43}$/.test(session.data.accessToken)
    || !(Date.parse(session.data.expiresAt) > Date.now())) throw new Error('invalid_session');
  row.loginMs = session.receivedAt - loginStart;
  row.stage = 'complete';
}

function summarize(key, samples) {
  const values = samples.map(sample => sample[key]).filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = p => values[Math.ceil(p * values.length) - 1] ?? null;
  return { count: values.length, min: values[0] ?? null, p50: percentile(0.5), p95: percentile(0.95), max: values.at(-1) ?? null };
}

const knownErrors = new Set(['unexpected_http_status', 'invalid_receipt', 'verification_token_missing', 'invalid_session']);
const startedAt = new Date().toISOString();
let measuredAt;
let measurementStart;
let stoppedEarly = false;
for (let index = 1; index <= profile.warmup + profile.samples; index++) {
  const phase = index <= profile.warmup ? 'warmup' : 'measurement';
  if (phase === 'measurement' && measurementStart === undefined) {
    measuredAt = new Date().toISOString();
    measurementStart = performance.now();
  }
  const row = { phase, index, startedAt: new Date().toISOString(), apiRequests: 0, mailboxRequests: 0 };
  try {
    await journey(row);
  } catch (error) {
    row.error = knownErrors.has(error.message) ? error.message : {
      AbortError: 'aborted', TimeoutError: 'timeout', SyntaxError: 'invalid_json', TypeError: 'request_or_response_error',
    }[error.name] ?? 'unexpected_error';
  }
  rows.push(row);
  if (row.error && (phase === 'warmup' || rows.length >= 3 && rows.slice(-3).every(sample => sample.error))) {
    stoppedEarly = true;
    break;
  }
}

const endedAt = new Date().toISOString();
const measuredSeconds = measurementStart === undefined ? 0 : (performance.now() - measurementStart) / 1000;
const samples = rows.filter(row => row.phase === 'measurement');
const failures = samples.filter(row => row.error).length;
const apiRequests = samples.reduce((count, row) => count + row.apiRequests, 0);
const mailboxRequests = samples.reduce((count, row) => count + row.mailboxRequests, 0);
const metrics = Object.fromEntries(['registerMs', 'mailboxMs', 'after202Ms', 'loginMs'].map(key => [key, summarize(key, samples)]));
const summary = { mode, runId, profile, gateway: gateway.origin, mailbox: mailbox.origin, node: process.version,
  startedAt, measuredAt, endedAt, measuredSeconds, attempted: samples.length, failures, stoppedEarly,
  apiRequests, mailboxRequests, apiRps: measuredSeconds ? apiRequests / measuredSeconds : null,
  journeysPerSecond: measuredSeconds ? samples.length / measuredSeconds : null, metrics };
const columns = ['phase', 'index', 'startedAt', 'apiRequests', 'mailboxRequests', 'registerMs', 'mailboxMs',
  'after202Ms', 'loginMs', 'stage', 'httpStatus', 'error'];
const csv = [columns.join(','), ...rows.map(row => columns.map(key => row[key] ?? '').join(','))].join('\n');
const reportRows = Object.entries(metrics).map(([name, metric]) =>
  `<tr><th scope="row">${name}</th>${Object.values(metric).map(value => `<td>${value ?? ''}</td>`).join('')}</tr>`);
const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Identity local baseline</title>
<h1>Identity local baseline</h1><p>${mode} · ${endedAt} · ${samples.length} lượt đo, ${failures} lỗi</p>
<table><caption>Độ trễ tính bằng ms</caption><thead><tr><th>Chỉ số</th><th>Số mẫu</th><th>Min</th><th>p50</th><th>p95</th><th>Max</th></tr></thead>
<tbody>${reportRows.join('')}</tbody></table><p><a href="samples.csv">Mẫu gốc CSV</a> · <a href="summary.json">Tóm tắt JSON</a></p></html>`;
await Promise.all([
  writeFile(join(output, 'samples.csv'), `${csv}\n`, { flag: 'wx' }),
  writeFile(join(output, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, { flag: 'wx' }),
  writeFile(join(output, 'report.html'), html, { flag: 'wx' }),
]);
console.log(JSON.stringify(summary, null, 2));
if (failures || stoppedEarly) process.exitCode = 1;
