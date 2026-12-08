import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import newman from 'newman';
import { coverage, outsideCoreScope } from './scope.mjs';

const root = new URL('./', import.meta.url);
const ucIds = (await readdir(root, { withFileTypes: true }))
  .filter(entry => entry.isDirectory() && /^uc-\d\d$/.test(entry.name))
  .map(entry => entry.name.replace('uc-', 'UC'))
  .sort();
assert.deepEqual(ucIds, Object.keys(coverage), 'Each UC directory needs one coverage entry');
const productScope = await readFile(new URL('../../docs/core-api/scope.md', root), 'utf8');
const activeUseCases = [...productScope.matchAll(/^\| \[?(UC\d{2}) ·/gm)].map(match => match[1]).sort();
assert.deepEqual(ucIds, activeUseCases, 'Each active use case in the product scope needs an integration suite');
const selected = process.argv.slice(2);
if (selected.length === 1 && selected[0] === '--list') {
  console.log(ucIds.join('\n'));
  process.exit(0);
}
for (const id of selected) assert.ok(ucIds.includes(id), 'Unknown integration use case: ' + id);
const ids = selected.length ? ucIds.filter(id => selected.includes(id)) : ucIds;
const reportDir = resolve(process.env.LF_UC_REPORT_DIR ?? '.local/uc-integration');
await mkdir(reportDir, { recursive: true });

function localOrigin(name, fallback, scheme) {
  const value = new URL(process.env[name] ?? fallback);
  if (value.protocol !== scheme || !['127.0.0.1', 'localhost', '[::1]'].includes(value.hostname) ||
      value.username || value.password || value.href !== value.origin + '/') {
    throw new Error(name + ' must be a loopback origin using ' + scheme);
  }
  return value.origin;
}

const gateway = localOrigin('LF_TEST_GATEWAY_URL', 'https://127.0.0.1:8443', 'https:');
const mailbox = localOrigin('LF_TEST_MAILBOX_URL', 'http://127.0.0.1:8025', 'http:');
const mediaOrigin = localOrigin('LF_TEST_MEDIA_URL', 'https://127.0.0.1:8444', 'https:');
assert.ok(process.env.COMPOSE_PROJECT_NAME && process.env.COMPOSE_FILE, 'Set the isolated Compose project and files');
const ca = resolve(process.env.NODE_EXTRA_CA_CERTS ?? '.local/tls/gateway-ca.crt');
await readFile(ca);
async function describePhoto(name) {
  const photo = await readFile(new URL(name, root));
  return { contentType: 'image/jpeg', sizeBytes: photo.length, sha256: createHash('sha256').update(photo).digest('hex') };
}
const [descriptor, secondPhotoDescriptor] = await Promise.all([
  describePhoto('./photo.jpg'), describePhoto('./photo-second.jpg'),
]);
const collection = {
  info: { name: 'Campus Lost & Found · Integration theo UC', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: [],
};

function fixtureValues(suite) {
  const run = 'uc-' + randomBytes(12).toString('hex');
  const email = suffix => run + '-' + suffix + '@example.test';
  const password = 'Synthetic!' + randomBytes(16).toString('hex');
  return {
    gateway, mailbox, mediaOrigin, run,
    searchWord: run.replace(/\d/g, digit => 'ghijklmnop'[Number(digit)]), missingId: randomUUID(), occurredAt: new Date().toISOString(),
    password, emailAQuery: encodeURIComponent(email('a')),
    newPassword: 'NewSynthetic!' + randomBytes(16).toString('hex'),
    emailA: email('a'), emailAUpper: email('a').toUpperCase(), emailB: email('b'), emailBUpper: email('b').toUpperCase(), emailC: email('c'), emailCUpper: email('c').toUpperCase(),
    emailLock: email('lock'), emailReset: email('reset'), privateEmail: email('private'),
    feedArea: 'feed-' + run, emptyArea: 'empty-' + run, keywordUpper: ('keyword-' + run).toUpperCase(), hiddenPost: run + '-hidden',
    ...suite.seed?.(run, password),
  };
}

async function runRequests(uc, suite) {
  const scenarios = typeof suite.cases === 'function' ? suite.cases(descriptor, secondPhotoDescriptor) : suite.cases;
  assert.ok(scenarios && Object.keys(scenarios).length > 0, uc + ' has no Newman scenario');
  const cases = suite.setup ? { 'Chuẩn bị dữ liệu': suite.setup(descriptor), ...scenarios } : scenarios;
  assert.ok(Object.values(cases).every(steps => Array.isArray(steps) && steps.length > 0), uc + ' contains an empty scenario');
  const namedSteps = new Map();
  const folder = {
    name: uc,
    item: Object.entries(cases).map(([scenario, steps]) => ({
      name: scenario,
      item: steps.map(step => {
        const id = randomUUID();
        namedSteps.set(id, { scenario, step: step.name });
        return { ...step, id };
      }),
    })),
  };
  collection.item.push(folder);
  const values = fixtureValues(suite);
  const environment = {
    name: uc,
    values: Object.entries(values).map(([key, value]) => ({ key, value, enabled: true })),
  };
  const summary = await new Promise((finish, reject) => {
    newman.run({
      collection: { info: collection.info, item: [folder] },
      environment, sslExtraCaCerts: ca, ignoreRedirects: true, insecureFileRead: false,
      timeout: 240_000, timeoutRequest: 10_000, timeoutScript: 25_000, reporters: [], bail: ['failure'],
    }, (error, summary) => error ? reject(error) : finish(summary));
  });
  const failures = new Map(summary.run.failures.map(entry => [entry.source?.id, entry.at]));
  // Newman records sandbox requests under the parent ID. The last execution is the main request.
  const executions = new Map(summary.run.executions.map(entry => [entry.item.id, entry]));
  const errors = [];
  const scenariosRun = new Map(Object.entries(cases).map(([name, steps]) => [name,
    { name, passed: 0, failed: 0, skipped: 0, expected: steps.length }]));
  let passed = 0;
  let skipped = 0;
  for (const [id, step] of namedSteps) {
    const execution = executions.get(id);
    const assertions = execution?.assertions ?? [];
    const scenario = scenariosRun.get(step.scenario);
    if (execution?.response && assertions.length > 0 &&
        assertions.every(assertion => !assertion.error && !assertion.skipped) && !failures.has(id)) {
      passed++;
      scenario.passed++;
    } else if (!execution && !failures.has(id)) {
      skipped++;
      scenario.skipped++;
    } else {
      scenario.failed++;
      errors.push({ ...step, http: execution?.response?.code ?? null,
        phase: failures.get(id) ?? 'request or assertion not completed' });
    }
  }
  if ([...failures.keys()].some(id => !namedSteps.has(id))) errors.push({ phase: 'Newman run-level error' });
  if (!errors.length && passed !== namedSteps.size) errors.push({ phase: 'Newman did not complete all requests' });
  return { requests: { passed, skipped, expected: namedSteps.size }, errors,
    scenarios: [...scenariosRun.values()].map(scenario => ({ ...scenario,
      status: scenario.failed ? 'fail' : scenario.skipped ? 'skipped' : 'pass',
    })) };
}

const byUc = {};
for (const uc of ids) {
  const result = { name: coverage[uc].name, coverage: coverage[uc].layer, gaps: coverage[uc].coreGaps ?? [] };
  try {
    const suite = await import(new URL('uc-' + uc.slice(2) + '/core.test.mjs', root));
    const { requests, scenarios, errors } = await runRequests(uc, suite);
    result.requests = requests;
    result.scenarios = scenarios;
    result.status = errors.length ? 'fail' : 'pass';
    if (errors.length) result.errors = errors;
  } catch (error) {
    result.status = 'fail';
    result.errors = [{ phase: 'Integration execution', step: error.message.split('\n')[0] }];
    console.error(uc, error);
  }
  byUc[uc] = result;
  console.log(uc, result.status, result.name, result.requests ? `(${result.requests.passed}/${result.requests.expected} requests)` : '');
  for (const error of result.errors ?? []) console.error('  ', error.scenario ?? '', error.step ?? '', error.http ?? '', error.phase);
}
const lines = ['## Tích hợp Core qua HTTPS theo UC', '',
  ...Object.entries(byUc).flatMap(([uc, data]) => [
    `- ${uc} · ${data.status} · ${data.name}`,
    ...(data.scenarios ?? []).map(scenario => `  - ${scenario.status} · ${scenario.name}`),
    ...(data.errors ?? []).map(error => '  - Lỗi · ' + [error.scenario, error.step, error.http, error.phase].filter(Boolean).join(' · ')),
    ...(data.gaps ?? []).map(gap => `  - Còn thiếu · ${gap}`),
  ]),
  ...(!selected.length ? ['', '### UC ngoài phạm vi Newman hiện tại', '',
    ...Object.entries(outsideCoreScope).map(([uc, reason]) => `- ${uc} · ${reason}`)] : []),
];
await Promise.all([
  writeFile(resolve(reportDir, 'collection.json'), JSON.stringify(collection, null, 2) + '\n'),
  writeFile(resolve(reportDir, 'newman-summary.json'), JSON.stringify({ byUc, ...(!selected.length && { outsideCoreScope }) }, null, 2) + '\n'),
  writeFile(resolve(reportDir, 'newman-summary.md'), lines.join('\n') + '\n'),
]);
if (Object.values(byUc).some(result => result.status !== 'pass')) process.exitCode = 1;
