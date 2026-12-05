import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import newman from 'newman';
import { feed, seedFeed } from './feed.mjs';
import { admin, avatar, identity, securityMail } from './identity.mjs';
import { seedIdentity, verifyPublicationOutbox } from './fixtures.mjs';
import { posts } from './posts.mjs';
import { coverage } from './scope.mjs';

const photo = await readFile(new URL('./photo.jpg', import.meta.url));
const descriptor = { contentType: 'image/jpeg', sizeBytes: photo.length, sha256: createHash('sha256').update(photo).digest('hex') };
const groups = { ...identity, ...posts(descriptor), ...feed, UC20: securityMail, UC27: admin };
groups.UC04['Đổi ảnh đại diện và đọc lại bản công khai'] = avatar(descriptor);
const ucIds = Array.from({ length: 30 }, (_, index) => 'UC' + String(index + 1).padStart(2, '0'));
const results = [];
const outbox = { name: 'Hai bài vừa đăng ghi một sự kiện outbox cho mỗi revision', status: 'skip', requiredForStaging: true, layer: 'PostgreSQL' };
const requestIds = new Map();

const collection = {
  info: { name: 'Campus Lost & Found · Integration theo UC', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: ucIds.filter(uc => groups[uc]).map(uc => ({
    name: uc,
    item: Object.entries(groups[uc]).map(([name, steps]) => {
      const result = { uc, name, expected: steps.length, passed: 0, errors: [] };
      results.push(result);
      return { name, item: steps.map(step => {
        const id = randomUUID();
        requestIds.set(id, result);
        return { ...step, id };
      }) };
    }),
  })),
};

const reportDir = resolve(process.env.LF_UC_REPORT_DIR ?? '.local/uc-integration');
await mkdir(reportDir, { recursive: true });
await writeFile(resolve(reportDir, 'collection.json'), JSON.stringify(collection, null, 2) + '\n');

function localOrigin(name, fallback, scheme) {
  const value = new URL(process.env[name] ?? fallback);
  if (value.protocol !== scheme || !['127.0.0.1', 'localhost', '[::1]'].includes(value.hostname) ||
      value.username || value.password || value.href !== value.origin + '/') {
    throw new Error(name + ' must be a loopback origin using ' + scheme);
  }
  return value.origin;
}

let failure;
try {
  const gateway = localOrigin('LF_TEST_GATEWAY_URL', 'https://127.0.0.1:8443', 'https:');
  const mailbox = localOrigin('LF_TEST_MAILBOX_URL', 'http://127.0.0.1:8025', 'http:');
  const mediaOrigin = localOrigin('LF_TEST_MEDIA_URL', 'https://127.0.0.1:8444', 'https:');
  if (!process.env.COMPOSE_PROJECT_NAME || !process.env.COMPOSE_FILE) throw new Error('Set the isolated Compose project and files');
  const ca = resolve(process.env.NODE_EXTRA_CA_CERTS ?? '.local/tls/gateway-ca.crt');
  await readFile(ca);

  const run = 'uc-' + randomBytes(12).toString('hex');
  seedFeed(run);
  const email = suffix => run + '-' + suffix + '@example.test';
  const password = 'Synthetic!' + randomBytes(16).toString('hex');
  const identityFixtures = seedIdentity(run, password);
  const environment = {
    name: 'Disposable local Sprint 1',
    values: Object.entries({
      gateway, mailbox, mediaOrigin, run, searchWord: run.replace(/\d/g, digit => 'ghijklmnop'[Number(digit)]), missingId: randomUUID(), occurredAt: new Date().toISOString(),
      ...identityFixtures, password, emailAQuery: encodeURIComponent(email('a')),
      newPassword: 'NewSynthetic!' + randomBytes(16).toString('hex'),
      emailA: email('a'), emailAUpper: email('a').toUpperCase(), emailB: email('b'),
      emailLock: email('lock'), emailReset: email('reset'), privateEmail: email('private'),
      feedArea: 'feed-' + run, emptyArea: 'empty-' + run, keywordUpper: ('keyword-' + run).toUpperCase(), hiddenPost: run + '-hidden',
    }).map(([key, value]) => ({ key, value, enabled: true })),
  };
  const summary = await new Promise((finish, reject) => {
    newman.run({
      collection, environment, sslExtraCaCerts: ca, ignoreRedirects: true, insecureFileRead: false,
      timeout: 240_000, timeoutRequest: 10_000, timeoutScript: 25_000, reporters: [],
    }, (error, summary) => error ? reject(error) : finish(summary));
  });
  const failedItems = new Set(summary.run.failures.map(entry => entry.source?.id));
  // Newman records sandbox requests against the current item too. Count the final main request once.
  const mainExecutions = new Map(summary.run.executions.map(execution => [execution.item.id, execution]));
  for (const execution of mainExecutions.values()) {
    const result = requestIds.get(execution.item.id);
    if (!result) continue;
    if (execution.response && execution.assertions?.length === 1 &&
        execution.assertions.every(assertion => !assertion.error && !assertion.skipped) && !failedItems.has(execution.item.id)) {
      result.passed++;
    } else {
      result.errors.push({
        step: execution.item.name, http: execution.response?.code ?? null,
        phase: summary.run.failures.find(entry => entry.source?.id === execution.item.id)?.at ?? 'missing assertion',
      });
    }
  }
  outbox.status = verifyPublicationOutbox(email('a')) ? 'pass' : 'fail';
  if (summary.run.failures.some(entry => !requestIds.has(entry.source?.id))) failure = 'Newman reported a run-level error';
} catch (error) {
  failure = error.message.split('\n')[0];
}

const byUc = Object.fromEntries(ucIds.map(uc => {
  const cases = [
    ...results.filter(result => result.uc === uc).map(({ name, expected, passed, errors }) => ({
      name, requiredForStaging: true, status: errors.length ? 'fail' : passed === expected ? 'pass' : 'skip',
      layer: 'Newman', requests: { passed, expected }, ...(errors.length && { errors }),
    })),
    ...(uc === 'UC21' ? [outbox] : []),
    ...coverage[uc].gaps.map(name => ({ name, status: 'skip', requiredForStaging: false })),
  ];
  const count = Object.fromEntries(['pass', 'fail', 'skip'].map(status => [status, cases.filter(item => item.status === status).length]));
  return [uc, { coverage: coverage[uc].layer, complete: cases.length > 0 && count.fail === 0 && count.skip === 0, ...count, cases }];
}));

const report = { ...(failure && { failure }), byUc };
await writeFile(resolve(reportDir, 'newman-summary.json'), JSON.stringify(report, null, 2) + '\n');
const lines = ['## Tích hợp Core qua HTTPS', '', '| UC | Đạt | Lỗi | Bỏ qua |', '| --- | ---: | ---: | ---: |',
  ...Object.entries(byUc).map(([uc, data]) => '| ' + [uc, data.pass, data.fail, data.skip].join(' | ') + ' |')];
await writeFile(resolve(reportDir, 'newman-summary.md'), lines.join('\n') + '\n');
for (const [uc, data] of Object.entries(byUc)) {
  console.log(uc + ' pass=' + data.pass + ' fail=' + data.fail + ' skip=' + data.skip);
  for (const item of data.cases) for (const error of item.errors ?? []) console.error('  ' + error.step + ' (HTTP ' + (error.http ?? '—') + ', ' + error.phase + ')');
}
if (failure) console.error(failure);
if (failure || Object.values(byUc).some(data => data.cases.some(item => item.requiredForStaging && item.status !== 'pass'))) {
  process.exitCode = 1;
}
