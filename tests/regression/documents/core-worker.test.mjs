import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMatchingWorker } from '../../../apps/core/dist/modules/matching/worker.js';
import { configuredDocumentMatcher, configuredDocumentProcessor } from '../../../apps/core/dist/modules/documents/providers.js';
import { reportDocumentFailure, jsonDocumentLogger } from '../../../apps/core/dist/modules/documents/diagnostics.js';

import { startDocumentTasks } from '../../../apps/core/dist/application/workers/document-workers.js';

const secret = 'PRIVATE_TOKEN_SIGNED_URL_OCR_PERSON';
const source = { post_id: 'lost-fake', type: 'lost', category_id: 'document_other', title: 'Fake lost', description: secret,
  author_account_id: 'fake-owner', revision: 2, document_details: {} };
const profile = { fields: { holderName: 'Test Person' }, categoryId: 'document_other', uncertain: false,
  uncertainFields: [], uncertaintyUnknown: false, inputConflicts: [] };
const candidate = { ...source, post_id: 'found-fake', type: 'found', profiles_private: [profile] };
const dbError = code => Object.assign(new Error(secret), { code, detail: secret, query: secret });

function database({ attempts = 1, fail, updateError, loseLease = false, legacy = false, documents = [] } = {}) {
  const observed = { state: null, backoff: null, notified: 0, rollback: 0, stored: [], steps: [] };
  async function query(sql, params = []) {
    const s = sql.replace(/\s+/g, ' ').trim();
    let step;
    if (s.includes('RETURNING o.event_id,o.post_id')) step = 'claim_job';
    else if (s.startsWith('SELECT * FROM public.document_matching_sources')) step = 'load_source';
    else if (s.startsWith('SELECT image_id,documents')) step = 'load_ocr';
    else if (s.startsWith('INSERT INTO public.document_post_profiles')) step = 'persist_profiles';
    else if (s.includes('SELECT s.*, p.profiles_private')) step = 'load_candidates';
    else if (s.startsWith('SELECT public.notify_match_suggestion')) step = 'notify_matches';
    else if (s.startsWith('INSERT INTO public.document_match_suggestions') || s.startsWith('DELETE FROM public.document_match_suggestions')) step = 'write_matches';
    else if (s.startsWith("UPDATE public.post_match_outbox SET delivery_status='completed'")) step = 'complete_job';
    else if (s.startsWith('UPDATE public.post_match_outbox SET delivery_status=$3')) step = 'update_job_status';
    else if (s.startsWith('UPDATE public.post_match_outbox SET lease_until=')) step = 'renew_lease';
    else if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(s)) {
      if (s === 'ROLLBACK') observed.rollback++;
      return { rows: [], rowCount: 1 };
    } else throw Error('Unexpected fixture SQL');
    observed.steps.push(step);
    if (step === 'update_job_status' && updateError) throw updateError;
    if (fail?.step === step) throw fail.error;
    if (step === 'claim_job') return { rows: [{ event_id: 'event-fake', post_id: source.post_id, revision: 2, attempts }], rowCount: 1 };
    if (step === 'load_source') return { rows: [source], rowCount: 1 };
    if (step === 'load_ocr') return { rows: documents.length ? [{ image_id: 'image-fake', documents }] : [], rowCount: documents.length ? 1 : 0 };
    if (step === 'load_candidates') return { rows: params[1] ? [] : [{ ...candidate, profiles_private: legacy
      ? [{ fields: { holderName: 'Test Person' }, uncertain: true, inputConflicts: ['issuer'] }] : [profile] }], rowCount: params[1] ? 0 : 1 };
    if (step === 'write_matches' && s.startsWith('INSERT')) observed.stored = JSON.parse(params[0]);
    if (step === 'notify_matches') observed.notified++;
    if (step === 'complete_job') observed.state = 'completed';
    if (step === 'update_job_status') { observed.state = params[2]; observed.backoff = params[3]; }
    return { rows: [], rowCount: step === 'renew_lease' && loseLease ? 0 : 1 };
  }
  return { observed, db: { query, async connect() { return { query, release() {} }; } } };
}
const provider = { async profiles() { return { profiles: [profile], state: 'ready' }; },
  async rank() { return { items: [{ otherPostId: 'found-fake', score: 100, evidenceLevel: 'weak',
    matchedFields: ['holderName'], conflictingFields: [], matcherVersion: 'document-fuzzy-v2' }] }; } };
function capture() {
  const logs = [];
  return { logs, logger: { error(fields, message) { logs.push({ ...fields, message }); } } };
}
async function service(t, handler) {
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    handler(request, response, text && request.headers['content-type']?.includes('application/json') ? JSON.parse(text) : undefined);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const before = { url: process.env.LF_MATCHING_SERVICE_URL, token: process.env.LF_INTERNAL_SERVICE_TOKEN,
    document: process.env.LF_DOCUMENT_SERVICE_URL };
  process.env.LF_MATCHING_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.LF_DOCUMENT_SERVICE_URL = process.env.LF_MATCHING_SERVICE_URL;
  process.env.LF_INTERNAL_SERVICE_TOKEN = secret.repeat(2);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const [key, value] of [['LF_MATCHING_SERVICE_URL', before.url], ['LF_INTERNAL_SERVICE_TOKEN', before.token],
      ['LF_DOCUMENT_SERVICE_URL', before.document]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  return configuredDocumentMatcher();
}
function json(response, data) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(data)); }
function safe(logs) {
  const text = JSON.stringify(logs);
  for (const forbidden of [secret, 'Test Person', 'Authorization', 'Bearer ', 'http://', 'https://', 'stack', 'query']) {
    assert.ok(!text.includes(forbidden), 'Diagnostic leaked forbidden data');
  }
}

test('real loopback HTTP 401 is logged at profile step; retries and fourth-attempt failure are unchanged', async t => {
  const matcher = await service(t, (_, response) => { response.statusCode = 401; response.end(secret); });
  for (const attempt of [1, 4]) {
    const { db, observed } = database({ attempts: attempt });
    const { logs, logger } = capture();
    assert.equal(await createMatchingWorker(db, matcher, logger)(), attempt === 1 ? 'retry' : 'failed');
    assert.equal(observed.state, attempt === 1 ? 'queued' : 'failed');
    assert.equal(observed.backoff, 2 ** attempt);
    assert.equal(logs[0].step, 'create_profiles');
    assert.equal(logs[0].error_code, 'SERVICE_HTTP_ERROR');
    assert.equal(logs[0].http_status, 401);
    assert.equal(logs[0].event_id, 'event-fake');
    assert.equal(logs[0].post_id, 'lost-fake');
    assert.equal(logs[0].revision, 2);
    assert.equal(logs[0].attempts, attempt);
    safe(logs);
  }
});

test('HTTP ranking failure has a different step from profile creation', async t => {
  const matcher = await service(t, (request, response) => {
    if (request.url === '/v1/profiles') json(response, { profiles: [profile], state: 'ready', matcherVersion: 'document-fuzzy-v2' });
    else { response.statusCode = 503; response.end(secret); }
  });
  const { db } = database(); const { logs, logger } = capture();
  assert.equal(await createMatchingWorker(db, matcher, logger)(), 'retry');
  assert.equal(logs[0].step, 'rank_candidates');
  assert.equal(logs[0].http_status, 503);
  safe(logs);
});

test('DB failures distinguish claim, source, OCR, profile writes, candidate reads, matches, notification and completion', async () => {
  for (const step of ['claim_job', 'load_source', 'load_ocr', 'persist_profiles', 'load_candidates', 'write_matches', 'notify_matches', 'complete_job']) {
    const error = dbError(step === 'notify_matches' ? '40P01' : '42501');
    const { db, observed } = database({ fail: { step, error } });
    const { logs, logger } = capture();
    const run = createMatchingWorker(db, provider, logger);
    if (step === 'claim_job') await assert.rejects(run, e => e === error);
    else { assert.equal(await run(), 'retry'); assert.equal(observed.state, 'queued'); }
    assert.equal(logs[0].step, step);
    assert.equal(logs[0].error_code, 'DATABASE_ERROR');
    assert.equal(logs[0].sqlstate, error.code);
    assert.equal(logs[0].http_status, undefined);
    if (['persist_profiles', 'write_matches', 'notify_matches', 'complete_job'].includes(step)) assert.equal(observed.rollback, 1);
    safe(logs);
  }
});

test('status-update error is logged separately with original failing step and then rethrown', async () => {
  const updateError = dbError('08006');
  const { db } = database({ fail: { step: 'load_source', error: dbError('42501') }, updateError });
  const { logs, logger } = capture();
  await assert.rejects(createMatchingWorker(db, provider, logger), e => e === updateError);
  assert.equal(logs.length, 2);
  assert.equal(logs[0].step, 'load_source');
  assert.equal(logs[1].step, 'update_job_status');
  assert.equal(logs[1].failed_step, 'load_source');
  assert.equal(logs[1].sqlstate, '08006');
  safe(logs);
});

test('lease loss stays stale without failed status; broken logger cannot prevent retries', async () => {
  const stale = database({ loseLease: true }); const { logs, logger } = capture();
  assert.equal(await createMatchingWorker(stale.db, provider, logger)(), 'stale');
  assert.equal(stale.observed.state, null); assert.equal(logs.length, 0);
  const retry = database({ fail: { step: 'load_source', error: dbError('42501') } });
  assert.equal(await createMatchingWorker(retry.db, provider, { error() { throw Error(secret); } })(), 'retry');
  assert.equal(retry.observed.state, 'queued');
});

test('worker preserves reliability metadata, legacy profile omissions and separate OCR regions', async () => {
  for (const legacy of [false, true]) {
    const docs = ['a', 'b'].map(id => ({ id, full_text: 'Fake OCR ' + id, uncertain: true, uncertain_texts: ['Fake noisy row ' + id] }));
    const { db, observed } = database({ documents: docs, legacy });
    let input, candidateProfiles;
    const matcher = { async profiles(value) { input = value; return provider.profiles(); },
      async rank(query, candidates) { candidateProfiles = candidates[0].profiles; assert.equal(query.profiles[0].uncertaintyUnknown, false); return provider.rank(); } };
    assert.equal(await createMatchingWorker(db, matcher)(), 'matched');
    assert.equal(input.documents.length, 2);
    assert.notEqual(input.documents[0].id, input.documents[1].id);
    assert.equal(input.documents[0].uncertain_texts[0], 'Fake noisy row a');
    assert.equal(candidateProfiles[0].uncertaintyUnknown, legacy ? undefined : false);
    assert.equal(candidateProfiles[0].uncertainFields === undefined, legacy);
    assert.equal(observed.state, 'completed'); assert.equal(observed.notified, 1);
  }
});

test('adapter classifies invalid JSON and contract versions without recording response bodies', async t => {
  let mode = 'json';
  const matcher = await service(t, (_, response) => {
    if (mode === 'json') response.end(secret);
    else json(response, { profiles: [], state: 'ready', matcherVersion: 'wrong' });
  });
  for (const [value, code] of [['json', 'SERVICE_INVALID_JSON'], ['version', 'SERVICE_CONTRACT_ERROR']]) {
    mode = value;
    await assert.rejects(matcher.profiles({ categoryId: 'document_other', title: 'fake', description: '', documentDetails: {}, documents: [] }), e => {
      assert.equal(e.code, code); assert.ok(!e.message.includes(secret)); return true;
    });
  }
});

test('adapter accepts optional reliability metadata and old profiles from Python', async t => {
  let legacy = false;
  const matcher = await service(t, (_, response) => json(response, { state: 'ready', matcherVersion: 'document-fuzzy-v2',
    profiles: [legacy ? { fields: { holderName: 'Test Person' }, uncertain: true, inputConflicts: ['issuer'] } : profile] }));
  const input = { categoryId: 'document_other', title: 'fake', description: '', documentDetails: {}, documents: [] };
  assert.equal((await matcher.profiles(input)).profiles[0].uncertaintyUnknown, false);
  legacy = true;
  assert.equal((await matcher.profiles(input)).profiles[0].uncertainFields, undefined);
});

test('network and timeout exception text is replaced with safe codes', async t => {
  const matcher = await service(t, (_, response) => response.end('{}'));
  for (const [error, code] of [[new TypeError(secret), 'SERVICE_NETWORK_ERROR'], [new DOMException(secret, 'TimeoutError'), 'SERVICE_TIMEOUT']]) {
    const mocked = t.mock.method(globalThis, 'fetch', async () => { throw error; });
    await assert.rejects(matcher.profiles({ categoryId: 'document_other', title: '', description: '', documentDetails: {}, documents: [] }), e => e.code === code && !e.message.includes(secret));
    mocked.mock.restore();
  }
});

test('loop-level fallback logging also strips exception stacks, URLs and arbitrary messages', () => {
  const { logs, logger } = capture();
  reportDocumentFailure(logger, { worker: 'matching', step: 'worker_loop' }, Object.assign(new Error(secret), { token: secret, url: secret }));
  assert.equal(logs[0].error_code, 'UNEXPECTED_ERROR'); safe(logs);
});

test('invalid null JSON payloads produce a contract code instead of an unexpected exception', async t => {
  const matcher = await service(t, (_, response) => json(response, null));
  await assert.rejects(matcher.profiles({ categoryId: 'document_other', title: '', description: '', documentDetails: {}, documents: [] }),
    e => e.code === 'SERVICE_CONTRACT_ERROR');
  await assert.rejects(configuredDocumentProcessor().analyse(Buffer.from('fake image')),
    e => e.code === 'SERVICE_CONTRACT_ERROR');
});

test('standalone worker emits a parseable JSON log line', () => {
  const lines = [];
  reportDocumentFailure(jsonDocumentLogger(line => lines.push(line)), { worker: 'matching', step: 'load_source' }, dbError('42501'));
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.step, 'load_source');
  assert.equal(entry.sqlstate, '42501');
  safe([entry]);
});

test('actual worker loop forwards the logger and retains its catch/retry boundary', async t => {
  await service(t, (_, response) => response.end('{}'));
  delete process.env.LF_DOCUMENT_SERVICE_URL;
  const { db } = database({ fail: { step: 'claim_job', error: dbError('42501') } });
  const entries = [];
  let received;
  const seen = new Promise(resolve => { received = resolve; });
  const logger = { error(fields, message) { entries.push({ ...fields, message }); if (fields.step === 'worker_loop') received(); } };
  const tasks = startDocumentTasks(db, {}, logger);
  t.after(() => tasks.stop());
  await seen;
  await tasks.stop();
  assert.deepEqual(entries.map(entry => entry.step), ['claim_job', 'worker_loop']);
  assert.ok(entries.every(entry => entry.sqlstate === '42501'));
  safe(entries);
});
