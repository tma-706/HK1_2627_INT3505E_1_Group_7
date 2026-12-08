import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScenarios } from './scenarios.mjs';
import { runResponseMatrix } from './response-matrix.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const mock = createRequire(new URL('../../infra/mock/package.json', import.meta.url));
const Ajv = mock('ajv/dist/2020.js');
const addFormats = mock('ajv-formats');
const flags = process.argv.slice(2);
assert.ok(flags.every(flag => ['--spec-only', '--require-all', '--all-responses'].includes(flag)), 'Unknown contract test option');
assert.ok(!flags.includes('--spec-only') || flags.length === 1, '--spec-only cannot be combined with HTTP checks');

function bundle() {
  const tmp = mkdtempSync(join(tmpdir(), 'lf-contract-'));
  try {
    const output = join(tmp, 'openapi.json');
    execFileSync(process.execPath, [mock.resolve('@redocly/cli/bin/cli.js'),
      'bundle', 'docs/api/core/v1/openapi.yaml', '--output', output], { cwd: repo, stdio: 'inherit' });
    return JSON.parse(readFileSync(output, 'utf8'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const spec = bundle();
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: true });
addFormats(ajv);

function resolve(node) {
  if (!node.$ref) return node;
  assert.ok(node.$ref.startsWith('#/'), 'Expected a reference inside the OpenAPI bundle');
  return node.$ref.slice(2).split('/').reduce((parent, key) => {
    const name = decodeURIComponent(key).replaceAll('~1', '/').replaceAll('~0', '~');
    assert.ok(Object.hasOwn(parent, name), 'Unresolved reference ' + node.$ref);
    return parent[name];
  }, spec);
}

const validators = new Map();
function compile(schema) {
  if (!validators.has(schema)) {
    // Bundle references point into #/components, including references nested in oneOf and arrays.
    validators.set(schema, ajv.compile({ ...schema, components: spec.components }));
  }
  return validators.get(schema);
}

function validate(schema, data, label) {
  const check = compile(schema);
  assert.ok(check(data), label + ': ' + ajv.errorsText(check.errors));
}

function compileContent(content = {}) {
  for (const media of Object.values(content)) if (media.schema) compile(media.schema);
}

const operations = new Map();
const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
for (const [path, pathItem] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(resolve(pathItem))) {
    if (!methods.has(method)) continue;
    const id = operation.operationId;
    assert.ok(id, method.toUpperCase() + ' ' + path + ' has no operationId');
    assert.ok(!operations.has(id), 'Duplicate operationId ' + id);
    const parameters = new Map();
    for (const reference of [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])]) {
      const parameter = resolve(reference);
      parameters.set(parameter.in + ':' + parameter.name, parameter);
      if (parameter.schema) compile(parameter.schema);
      compileContent(parameter.content);
    }
    const placeholders = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
    assert.deepEqual([...parameters.values()].filter(p => p.in === 'path' && p.required).map(p => p.name).sort(),
      [...placeholders].sort(), id + ': required path parameters');
    if (operation.requestBody) compileContent(resolve(operation.requestBody).content);
    assert.ok(Object.keys(operation.responses ?? {}).length, id + ': no responses');
    for (const reference of Object.values(operation.responses)) {
      const response = resolve(reference);
      compileContent(response.content);
      for (const headerReference of Object.values(response.headers ?? {})) {
        const header = resolve(headerReference);
        if (header.schema) compile(header.schema);
        compileContent(header.content);
      }
    }
    operations.set(id, { path, method: method.toUpperCase(), operation, placeholders });
  }
}

const expectedMissing = JSON.parse(readFileSync(new URL('./unimplemented.json', import.meta.url)));
assert.equal(new Set(expectedMissing).size, expectedMissing.length, 'Duplicate operation in unimplemented.json');
for (const id of expectedMissing) assert.ok(operations.has(id), 'Unknown operation in unimplemented.json: ' + id);
console.log('OpenAPI operations with compiled schemas: ' + operations.size);

function origin(variable, fallback, protocol) {
  const target = new URL(process.env[variable] ?? fallback);
  assert.ok(target.protocol === protocol && ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
    && target.href === target.origin + '/', variable + ' must target a local test service origin');
  return target;
}

async function checkRuntime() {
  const project = process.env.COMPOSE_PROJECT_NAME;
  assert.match(project ?? '', /^lf-contract-[a-z0-9_-]+$/, 'Use a disposable lf-contract-* Compose project');
  const gateway = origin('LF_TEST_GATEWAY_URL', 'https://127.0.0.1:8443', 'https:');
  const media = origin('LF_TEST_MEDIA_URL', 'https://127.0.0.1:8444', 'https:');
  const mailbox = origin('LF_TEST_MAILBOX_URL', 'http://127.0.0.1:8025', 'http:');
  const api = new URL(spec.servers[0].url, gateway);
  assert.equal(api.origin, gateway.origin, 'OpenAPI server must use the local test gateway');
  const prefix = api.pathname.replace(/\/$/, '');
  const verified = new Set();
  const covered = new Map();
  const fixtures = new Map();
  const failures = new Set();
  const absent = new Set();

  function request(entry, { params = {}, query, body, headers = {}, token, malformedJson = false } = {}) {
    const path = entry.path.replace(/\{([^}]+)\}/g, (_, key) => {
      assert.ok(params[key], entry.path + ': missing path parameter ' + key);
      return encodeURIComponent(params[key]);
    });
    const url = new URL(prefix + path, gateway);
    if (query) url.search = new URLSearchParams(query);
    return fetch(url, {
      method: entry.method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { ...headers, ...(token && { Authorization: 'Bearer ' + token }),
        ...((body !== undefined || malformedJson) && { 'Content-Type': 'application/json' }) },
      body: malformedJson ? '{' : body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function call(id, status, options) {
    const entry = operations.get(id);
    assert.ok(entry, 'Unknown scenario operation: ' + id);
    assert.ok(!expectedMissing.includes(id), id + ': remove the implemented operation from unimplemented.json');
    const label = id + ' ' + status;
    if (status < 400 && entry.operation.requestBody) {
      const requestBody = resolve(entry.operation.requestBody);
      if (requestBody.required) assert.notEqual(options?.body, undefined, label + ': missing request fixture');
      if (options?.body !== undefined) {
        const schema = requestBody.content['application/json']?.schema;
        if (schema) {
          try {
            validate(schema, JSON.parse(JSON.stringify(options.body)), label + ' request fixture');
          } catch (error) {
            failures.add(error.message);
          }
        }
      }
    }
    const response = await request(entry, options);
    assert.equal(response.status, status, label + ': unexpected HTTP status');
    const bytes = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get('content-type')?.split(';')[0].trim();
    const isJson = type === 'application/json' || type?.endsWith('+json');
    const data = isJson && bytes.length ? JSON.parse(bytes) : bytes;
    try {
      assert.ok(entry.operation.responses[status], label + ': status is absent from OpenAPI');
      const contract = resolve(entry.operation.responses[status]);
      for (const [name, reference] of Object.entries(contract.headers ?? {})) {
        const header = resolve(reference);
        const value = response.headers.get(name);
        if (header.required) assert.notEqual(value, null, label + ': missing header ' + name);
        if (value !== null && header.schema) {
          const schema = resolve(header.schema);
          const numeric = ['number', 'integer'].includes(schema.type) && /^-?\d+(?:\.\d+)?$/.test(value);
          validate(header.schema, numeric ? Number(value) : value, label + ' header ' + name);
        }
      }
      if (!contract.content) {
        assert.equal(bytes.length, 0, label + ': expected an empty body');
      } else {
        const format = contract.content[type];
        assert.ok(format, label + ': unexpected Content-Type ' + type);
        if (isJson) {
          assert.ok(bytes.length, label + ': empty JSON response');
          if (format.schema) validate(format.schema, data, label);
          if (type === 'application/problem+json') assert.equal(data.status, status, label + ': Problem.status');
        } else if (type === 'image/webp') {
          assert.ok(bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF'
            && bytes.toString('ascii', 8, 12) === 'WEBP', label + ': expected WebP bytes');
        } else {
          assert.fail(label + ': add a validator for ' + type);
        }
      }
      if (!covered.has(id)) covered.set(id, new Set());
      covered.get(id).add(String(status));
      if (status >= 200 && status < 300) {
        verified.add(id);
        if (!fixtures.has(id)) fixtures.set(id, options ?? {});
      }
    } catch (error) {
      failures.add(error.message);
    }
    return data;
  }

  for (const id of expectedMissing) {
    const entry = operations.get(id);
    const params = Object.fromEntries(entry.placeholders.map(name => [name, randomUUID()]));
    const response = await request(entry, { params });
    const isJson = response.headers.get('content-type')?.startsWith('application/json');
    const payload = isJson ? await response.json() : await response.text();
    // A resource-level OpenAPI 404 is different from Fastify's unregistered-route response.
    const path = new URL(response.url).pathname;
    if (response.status === 404 && payload?.message === 'Route ' + entry.method + ':' + path + ' not found'
      && payload.error === 'Not Found' && payload.statusCode === 404) {
      absent.add(id);
    } else {
      failures.add(id + ': expected an unregistered route, got HTTP ' + response.status
        + '. Add a scenario if the operation is now implemented.');
    }
  }

  try {
    const allResponses = flags.includes('--all-responses');
    const check = async (...args) => {
      try {
        return await call(...args);
      } catch (error) {
        failures.add(error.message);
      }
    };
    const context = await runScenarios(call, { mailbox, media, project, errorCase: allResponses ? check : undefined });
    if (allResponses) {
      await runResponseMatrix(check, { operations, fixtures, covered, project, ...context });
    }
  } catch (error) {
    failures.add(error.message);
  }

  for (const id of absent) console.log('UNIMPLEMENTED ' + id);
  for (const id of verified) console.log('VERIFIED ' + id);
  for (const id of operations.keys()) {
    if (!verified.has(id) && !absent.has(id)) failures.add('No passing HTTP contract scenario for ' + id);
  }
  if (flags.includes('--require-all') && absent.size) {
    failures.add('Required all operations to be implemented, but ' + absent.size + ' routes are missing.');
  }
  if (flags.includes('--all-responses')) {
    let totalResponses = 0;
    let testedResponses = 0;
    let fullyCovered = 0;
    for (const [id, { operation }] of operations) {
      if (absent.has(id)) continue;
      const responses = Object.keys(operation.responses);
      const missing = responses.filter(status => !covered.get(id)?.has(status));
      totalResponses += responses.length;
      testedResponses += responses.length - missing.length;
      if (missing.length) failures.add(id + ': missing HTTP contract cases for ' + missing.join(', '));
      else fullyCovered++;
    }
    console.log(`HTTP response coverage: ${testedResponses}/${totalResponses} responses, ${fullyCovered}/${operations.size - absent.size} complete operations`);
  }
  for (const failure of failures) console.error('FAIL ' + failure);
  console.log('HTTP contract: ' + verified.size + ' verified, ' + absent.size + ' unimplemented, '
    + operations.size + ' total operations');
  if (failures.size) process.exitCode = 1;
}

if (!flags.includes('--spec-only')) await checkRuntime();
