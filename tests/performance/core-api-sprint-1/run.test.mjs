import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPhase, stopCondition, summarize, validateConfiguration } from './run.mjs';
import { endpoints } from './journeys.mjs';
import { compareLatency } from './compare.mjs';
import { profiles, signals } from './workloads.mjs';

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

test('rejects impossible sample floors and allows a healthy recovery to pass', () => {
  validateConfiguration();
  const profile = profiles['discovery-spike'];
  const recovery = profile.phases.at(-1);
  const broken = { bad: { phases: [{ ...recovery, repeats: 2 }] } };
  assert.throws(() => validateConfiguration(broken, {}), /too_few_planned_samples:bad:recovery/);
  const cases = Array.from({ length: recovery.cycle.length * recovery.repeats },
    (_, index) => recovery.cycle[index % recovery.cycle.length]);
  const samples = cases.flatMap(caseId => ['journey', ...signals[caseId]]
    .map(metric => ({ caseId, metric, ok: true, ms: 10 })));
  assert.equal(assessPhase(recovery, samples, { started: cases.length }, null).verdict, 'pass');
  assert.equal(assessPhase(recovery, samples, { started: cases.length }, null, 40).verdict, 'insufficient');
});

test('requires three comparable baselines and flags repeated drift in median p95', () => {
  const report = (values, measurementHash = 'same') => ({
    profile: 'discovery-volume', verdict: 'pass', measurementHash, node: 'v22.23.0',
    configuration: { minSuccessfulJourneys: 40 },
    runner: { os: 'Linux', arch: 'X64', image: 'ubuntu24' },
    phases: Object.fromEntries(values.map((value, index) => ['window-' + (index + 1),
      { cases: { 'owner-volume': { journey: { p95Ms: value, successes: 40 } } } }])),
  });
  const history = [report([11, 10, 9]), report([11, 12, 15]), report([13, 15, 200]), report([7, 7, 7], 'different')];
  const [notEnough] = compareLatency(report([21, 22, 100]), history.slice(1));
  assert.equal(notEnough.baselineRuns, 2);
  assert.equal(notEnough.verdict, 'collecting');
  assert.equal(notEnough.warning, undefined);
  const [regression] = compareLatency(report([21, 22, 100]), history);
  assert.equal(regression.currentMs, 22);
  assert.equal(regression.baselineMs, 12);
  assert.equal(regression.upperMs, 20);
  assert.equal(regression.warning, true);
  assert.equal(regression.verdict, 'regression');
  assert.equal(compareLatency(report([20, 22, 100]), history)[0].verdict, 'warning');
  assert.equal(compareLatency(report([13, 14, 100]), history)[0].verdict, 'pass');
  assert.equal(compareLatency(report([50, 50, 50], null), [report([5, 5, 5], null)])[0].baselineRuns, 0);
  assert.equal(compareLatency(report([13, 14, 100]), history)[0].warning, false);
});
