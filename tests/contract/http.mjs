import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScenarios } from './scenarios.mjs';
import { markdownReport } from './http-report.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const req = createRequire(import.meta.url), Ajv = req('ajv/dist/2020.js'), addFormats = req('ajv-formats');
const manifestFile = resolve(process.env.LF_CONTRACT_MANIFEST ?? '');
assert.ok(manifestFile.startsWith(resolve(root, '.local/contract/http') + '/') || manifestFile.startsWith(resolve(root, '.local/contract/http') + '\\'), 'Only a generated local test manifest is allowed');
const context = JSON.parse(readFileSync(manifestFile, 'utf8'));
assert.match(context.project, /^lf-contract-[a-f0-9]{12}$/);
for (const key of ['gateway', 'media', 'fixture'])
    assert.equal(new URL(context[key]).hostname, '127.0.0.1');
const bundle = join(context.evidence, 'openapi.json');
execFileSync(process.execPath, [req.resolve('@redocly/cli/bin/cli.js'), 'bundle', 'docs/api/core/v1/openapi.yaml', '--output', bundle], { cwd: root, stdio: 'inherit' });
const spec = JSON.parse(readFileSync(bundle, 'utf8'));
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
const methods = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'trace']);
const operations = new Map(), validators = new Map(), coverage = new Map(), cases = [], groups = [], fixtures = new Map();
function deref(x) { return x?.$ref ? x.$ref.slice(2).split('/').reduce((o, k) => o[k.replaceAll('~1', '/').replaceAll('~0', '~')], spec) : x; }
function validate(schema, data, label) {
    if (!validators.has(schema))
        validators.set(schema, ajv.compile({ ...schema, components: spec.components }));
    const v = validators.get(schema);
    assert.ok(v(data), `${label}: ${ajv.errorsText(v.errors)}`);
}
for (const [path, item] of Object.entries(spec.paths))
    for (const [method, operation] of Object.entries(item)) {
        if (!methods.has(method))
            continue;
        assert.ok(operation.operationId && !operations.has(operation.operationId));
        operations.set(operation.operationId, { path, method: method.toUpperCase(), operation,
            parameters: [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(deref) });
    }
async function call(id, expected, options = {}) {
    const entry = operations.get(id);
    assert.ok(entry, 'Unknown operation: ' + id);
    const path = entry.path.replace(/\{([^}]+)\}/g, (_, key) => { assert.ok(options.params?.[key], `${id}: missing ${key}`); return encodeURIComponent(options.params[key]); });
    const url = new URL('/api/v1' + path, context.gateway);
    if (options.query)
        url.search = new URLSearchParams(options.query);
    if (expected < 300 && options.body !== undefined) {
        const media = deref(entry.operation.requestBody)?.content?.['application/json'];
        if (media?.schema)
            validate(media.schema, options.body, id + ' request');
    }
    const started = Date.now();
    const res = await fetch(url, { method: entry.method, redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { ...(options.token && { Authorization: 'Bearer ' + options.token }),
            ...((options.body !== undefined || options.malformed) && { 'Content-Type': 'application/json' }), ...options.headers },
        body: options.malformed ? '{' : options.body === undefined ? undefined : JSON.stringify(options.body) });
    const bytes = Buffer.from(await res.arrayBuffer());
    const contentType = res.headers.get('content-type')?.split(';')[0];
    const data = contentType?.includes('json') && bytes.length ? JSON.parse(bytes) : bytes;
    const record = { operationId: id, expected, actual: res.status, durationMs: Date.now() - started, pass: false };
    cases.push(record);
    try {
        const response = deref(entry.operation.responses[res.status]);
        assert.ok(response, `${id}: undocumented HTTP ${res.status}`);
        for (const [key, ref] of Object.entries(response.headers ?? {})) {
            const header = deref(ref), value = res.headers.get(key);
            if (header.required)
                assert.notEqual(value, null, `${id}: missing ${key}`);
            if (value !== null && header.schema)
                validate(header.schema, ['number', 'integer'].includes(deref(header.schema).type) ? Number(value) : value, id + ' header ' + key);
        }
        if (response.content) {
            const media = response.content[contentType];
            assert.ok(media, `${id}: unexpected Content-Type ${contentType}`);
            if (contentType.includes('json')) {
                if (media.schema)
                    validate(media.schema, data, id + ' response');
            }
            else if (contentType === 'image/webp')
                assert.ok(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP', id + ': invalid WebP');
            else
                throw new Error(id + ': missing validator for ' + contentType);
        }
        else
            assert.equal(bytes.length, 0, id + ': expected an empty body');
        if (contentType === 'application/problem+json')
            assert.equal(data.status, res.status);
        assert.equal(res.status, expected, `${id}: expected HTTP ${expected}, got ${res.status}${data?.code ? ' (' + data.code + ')' : ''}`);
        if (!coverage.has(id))
            coverage.set(id, new Set());
        coverage.get(id).add(String(res.status));
        record.pass = true;
        if (expected >= 200 && expected < 300 && !fixtures.has(id))
            fixtures.set(id, options);
        return data;
    }
    catch (error) {
        record.failure = error.message;
        throw error;
    }
}
async function group(name, action) {
    const started = Date.now();
    try {
        await action();
        groups.push({ name, pass: true, durationMs: Date.now() - started });
        console.log('PASS ' + name);
    }
    catch (error) {
        groups.push({ name, pass: false, failure: error.message, durationMs: Date.now() - started });
        console.error('FAIL ' + name + ': ' + error.message);
    }
}
async function fixture(path, body) {
    const res = await fetch(context.fixture + path, { method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Bearer ${context.secret}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal(res.status, 200);
    return res.json();
}
function inspect(text) {
    const output = execFileSync('docker', [...context.compose, 'exec', '-T', 'db', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin', '-d', 'campus', '-c', text], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    return output ? JSON.parse(output) : null;
}
function sql(text) { execFileSync('docker', [...context.compose, 'exec', '-T', 'db', 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin', '-d', 'campus'], { input: text, stdio: ['pipe', 'ignore', 'inherit'] }); }
try {
    await runScenarios({ call, group, fixture, sql, inspect, context, operations, fixtures });
}
catch (error) {
    groups.push({ name: 'suite setup', pass: false, failure: error.message });
}
const matrix = [...operations].map(([id, e]) => ({ operationId: id, method: e.method, path: e.path, testedStatuses: [...(coverage.get(id) ?? [])], declaredStatuses: Object.keys(e.operation.responses),
    successful: [...(coverage.get(id) ?? [])].some(s => Number(s) >= 200 && Number(s) < 300) }));
const missingResponses = matrix.flatMap(x => x.declaredStatuses.filter(s => !x.testedStatuses.includes(s)).map(status => ({operationId:x.operationId,status})));
const missing = matrix.filter(x => !x.successful).map(x => x.operationId);
const report = { strategy: 'Core/Worker/PostgreSQL/S3/HTTPS real; email, Google certificate network and AI inference controlled fixtures', operations: matrix.length,
    responsePairsAttempted: new Set(cases.map(x => `${x.operationId}:${x.actual}`)).size,
    responsePairsValidated: matrix.reduce((n, x) => n + x.testedStatuses.length, 0), declaredResponsePairs: matrix.reduce((n, x) => n + x.declaredStatuses.length, 0),
    missingResponses, successCovered: matrix.length - missing.length, missingSuccess: missing, cases, groups, matrix, pass: !missing.length && !missingResponses.length && groups.every(g => g.pass) && cases.every(c => c.pass) };
writeFileSync(join(context.evidence, 'summary.json'), JSON.stringify(report, null, 2));
writeFileSync(join(context.evidence, 'summary.md'), markdownReport(report));
console.log(`HTTP contract: ${report.successCovered}/${report.operations} operations with success; ${report.responsePairsValidated}/${report.declaredResponsePairs} response pairs; ${cases.length} calls; ${report.pass ? 'PASS' : 'FAIL'}`);
if (missingResponses.length)
    console.error('Missing response coverage: ' + missingResponses.map(x => `${x.operationId}:${x.status}`).join(', '));
if (missing.length)
    console.error('Missing success coverage: ' + missing.join(', '));
process.exitCode = report.pass ? 0 : 1;
