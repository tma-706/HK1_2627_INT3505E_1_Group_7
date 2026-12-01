import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPhase, stopCondition, summarize } from './run.mjs';
import { endpoints } from './journeys.mjs';

test('percentiles use successful samples, and failures remain in the denominator', () => {
  const samples = Array.from({ length: 20 }, (_, index) => ({ ms: index + 1, ok: true }));
  samples.push({ ms: 500, ok: false });
  assert.deepEqual(summarize(samples), {
    attempts: 21, successes: 20, failures: 1, errorPct: 100 / 21, p50Ms: 10, p95Ms: 19, p99Ms: 20,
  });
  assert.equal(summarize([]).p95Ms, null);
});

const phase = { cycle: ['uc13-detail'], repeats: 20 };
const rows = Array.from({ length: 19 }, () => ([
  { caseId: 'uc13-detail', metric: 'journey', ok: true, ms: 11 },
  { caseId: 'uc13-detail', metric: 'http.getPublicPost', ok: true, ms: 10 },
])).flat();

test('accepts the exact load floor and requires both business samples and named signals', () => {
  assert.equal(assessPhase(phase, rows, { started: 19 }, null).verdict, 'pass');
  assert.equal(assessPhase(phase, rows, { started: 18 }, null).verdict, 'insufficient');
  assert.equal(assessPhase(phase, rows.slice(0, 4), { started: 19 }, null).verdict, 'insufficient');
  assert.equal(assessPhase(phase, rows.filter(row => row.metric === 'journey'), { started: 19 }, null).verdict, 'insufficient');
});

test('keeps a valid failure even when evidence is insufficient', () => {
  const result = assessPhase(phase, [...rows.slice(0, 2),
    { caseId: 'uc13-detail', metric: 'journey', ok: false, ms: 30 }], { started: 2 }, null);
  assert.equal(result.verdict, 'failure');
  assert.ok(result.failures.length);
  assert.ok(result.insufficient.length);
});

test('pressure stop requires a full sample floor and triggers at the exact failure boundary', () => {
  const config = { windowMs: 5000, minWindowAttempts: 10, maxFailurePct: 20 };
  const samples = count => Array.from({ length: 10 }, (_, index) => ({ ok: index >= count, finishedAt: 6000 }));
  assert.equal(stopCondition(samples(1), config, 6001), null);
  assert.equal(stopCondition(samples(2).slice(0, 9), config, 6001), null);
  assert.equal(stopCondition(samples(2), config, 6001).failurePct, 20);
  assert.equal(stopCondition(samples(3), config, 6001).failurePct, 30);
  assert.equal(stopCondition(samples(3), config, 11001), null);
});

test('restricts the runner to the isolated HTTPS gateway and media and HTTP mailbox', () => {
  assert.equal(endpoints({}).gateway, 'https://127.0.0.1:8443');
  for (const url of ['https://example.test', 'http://127.0.0.1:8443', 'https://127.0.0.1:8443/api/v1']) {
    assert.throws(() => endpoints({ LF_TEST_GATEWAY_URL: url }), /isolated_loopback/);
  }
});
