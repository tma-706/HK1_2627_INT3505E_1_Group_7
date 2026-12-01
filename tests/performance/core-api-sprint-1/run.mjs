import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { CaseError, check, client, endpoints, journeys, prepare } from './journeys.mjs';
import { evidence, profiles, signals, suites } from './workloads.mjs';

const safeError = error => error instanceof CaseError ? error.message : 'unexpected_runner_error';
const pct = (count, total) => total ? 100 * count / total : null;
const round = value => Math.round(value * 100) / 100;

export function summarize(samples) {
  const success = samples.filter(sample => sample.ok).map(sample => sample.ms).sort((a, b) => a - b);
  const failures = samples.length - success.length;
  const percentile = fraction => success.length ? round(success[Math.ceil(fraction * success.length) - 1]) : null;
  return { attempts: samples.length, successes: success.length, failures, errorPct: pct(failures, samples.length),
    p50Ms: percentile(0.50), p95Ms: percentile(0.95), p99Ms: percentile(0.99) };
}

export function assessPhase(phase, samples, counts, stopped, minSuccessfulJourneys = evidence.minSuccessfulJourneys) {
  const planned = phase.cycle.length * phase.repeats;
  const cases = Object.fromEntries([...new Set(phase.cycle)].map(caseId => {
    const metrics = Object.groupBy(samples.filter(sample => sample.caseId === caseId), sample => sample.metric);
    return [caseId, Object.fromEntries(Object.entries(metrics).map(([metric, rows]) => [metric, summarize(rows)]))];
  }));
  const failures = [];
  const insufficient = [];
  if (counts.started / planned < evidence.minStartRatio) insufficient.push('start_ratio_below_budget');
  for (const [caseId, metrics] of Object.entries(cases)) {
    if ((metrics.journey?.successes ?? 0) < minSuccessfulJourneys) insufficient.push(caseId + ':journey_samples');
    if (metrics.journey?.errorPct > evidence.maxJourneyFailurePct) failures.push(caseId + ':journey_error_budget');
    for (const metric of signals[caseId]) {
      if (!metrics[metric]?.successes) insufficient.push(caseId + ':' + metric);
    }
  }
  return { cases, failures, insufficient, stopped,
    verdict: failures.length || stopped ? 'failure' : insufficient.length ? 'insufficient' : 'pass' };
}

export function stopCondition(samples, config, now) {
  if (!config) return null;
  const window = samples.filter(row => row.finishedAt >= now - config.windowMs);
  const failurePct = pct(window.filter(row => !row.ok).length, window.length);
  return window.length >= config.minWindowAttempts && failurePct >= config.maxFailurePct
    ? { failurePct, attempts: window.length, windowMs: config.windowMs } : null;
}

export function validateConfiguration(configuredProfiles = profiles, configuredSuites = suites) {
  for (const [name, profile] of Object.entries(configuredProfiles)) {
    const minimum = profile.minSuccessfulJourneys ?? evidence.minSuccessfulJourneys;
    check(Number.isInteger(minimum) && minimum > 0, 'invalid_sample_floor_' + name);
    check(profile.phases.length > 0, 'empty_profile_' + name);
    check(new Set(profile.phases.map(phase => phase.name)).size === profile.phases.length, 'duplicate_phase_' + name);
    for (const phase of profile.phases) {
      check(phase.rate > 0 && phase.rate <= evidence.maxRate && Number.isInteger(phase.repeats) && phase.repeats > 0
        && Number.isInteger(phase.maxInFlight) && phase.maxInFlight > 0 && phase.maxInFlight <= evidence.maxInFlight
        && phase.cycle.length > 0 && phase.cycle.every(id => journeys[id] && signals[id]?.length),
      'invalid_phase_' + name);
      for (const [caseId, entries] of Object.entries(Object.groupBy(phase.cycle, id => id))) {
        check(entries.length * phase.repeats >= minimum, ['too_few_planned_samples', name, phase.name, caseId].join(':'));
      }
    }
  }
  for (const [name, group] of Object.entries(configuredSuites)) {
    check(group.length && group.every(id => configuredProfiles[id]), 'invalid_suite_' + name);
  }
}

async function runJourney(phase, caseId, index, target, fixture, samples, startedAt) {
  let journey;
  const observe = async (metric, action, start = performance.now()) => {
    let error;
    try {
      return await action();
    } catch (caught) {
      error = safeError(caught);
      throw caught;
    } finally {
      const finishedAt = performance.now();
      const sample = { phase, caseId, index, metric, ok: !error, ms: finishedAt - start,
        startedAt: start - startedAt, finishedAt: finishedAt - startedAt, ...(error && { error }) };
      samples.push(sample);
      if (metric === 'journey') journey = sample;
    }
  };
  try {
    await observe('journey', () => journeys[caseId](client(target, observe), fixture, index));
  } catch {
    // The failure is recorded at both the operation and journey level.
  }
  return journey;
}

async function runPhase(profile, phase, target, fixture, indexes, samples, runStart) {
  const phaseSamples = [];
  const completed = [];
  const pending = new Set();
  const dispatchDelays = [];
  const count = phase.repeats * phase.cycle.length;
  const interval = 1000 / phase.rate;
  const startedAt = performance.now();
  const stop = phase.name === 'recovery' ? undefined : profile.stop;
  let stopped = null;
  let dropped = 0;
  let started = 0;
  for (let n = 0; n < count; n++) {
    const due = startedAt + n * interval;
    if (due > performance.now()) await delay(due - performance.now());
    if (stopped) break;
    const lag = Math.max(0, performance.now() - due);
    if (pending.size >= phase.maxInFlight || lag >= interval) {
      dropped++;
      continue;
    }
    const caseId = phase.cycle[n % phase.cycle.length];
    const index = indexes.get(caseId) ?? 0;
    indexes.set(caseId, index + 1);
    started++;
    dispatchDelays.push({ ok: true, ms: lag });
    const task = runJourney(phase.name, caseId, index, target, fixture, phaseSamples, runStart).then(journey => {
      completed.push(journey);
      const trigger = stopCondition(completed, stop, performance.now() - runStart);
      if (!stopped && trigger) stopped = { ...trigger, atMs: round(performance.now() - runStart), scheduledRate: phase.rate };
    });
    pending.add(task);
    // Remove only the settled task. The phase still drains every in-flight journey before evaluating.
    task.then(() => pending.delete(task));
  }
  await Promise.all(pending);
  samples.push(...phaseSamples);
  const scheduledMs = count * interval;
  if (!stopped) {
    const remaining = startedAt + scheduledMs - performance.now();
    if (remaining > 0) await delay(Math.ceil(remaining));
  }
  const duration = performance.now() - startedAt;
  const assessment = assessPhase(phase, phaseSamples, { started }, stopped, profile.minSuccessfulJourneys);
  return {
    ...assessment, planned: count, started, dropped, notScheduledAfterStop: count - started - dropped,
    startedAtMs: round(startedAt - runStart), scheduledMs: round(scheduledMs), elapsedMs: round(duration),
    offeredJourneyStartsPerSec: phase.rate, startsPerScheduledSecond: round(started * 1000 / scheduledMs),
    successfulJourneysPerElapsedSecond: round(completed.filter(row => row.ok).length * 1000 / duration),
    apiCallsPerElapsedSecond: round(phaseSamples.filter(row => row.metric.startsWith('http.')
      && row.metric !== 'http.uploadObject').length * 1000 / duration),
    schedulerLag: summarize(dispatchDelays),
  };
}

function escape(value) {
  return String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
}

async function writeReport(directory, report, samples) {
  await mkdir(directory, { recursive: true });
  const csvColumns = ['phase', 'caseId', 'index', 'metric', 'ok', 'ms', 'startedAt', 'finishedAt', 'error'];
  await Promise.all([
    writeFile(join(directory, 'summary.json'), JSON.stringify(report, null, 2) + '\n'),
    writeFile(join(directory, 'samples.csv'), csvColumns.join(',') + '\n' + samples
      .map(row => csvColumns.map(key => row[key] ?? '').join(',')).join('\n') + '\n'),
    writeFile(join(directory, 'report.html'), '<!doctype html><html lang="vi"><meta charset="utf-8">'
      + '<title>Core API · Kiểm thử hiệu năng</title><h1>Core API · ' + escape(report.profile)
      + '</h1><pre>' + escape(JSON.stringify(report, null, 2)) + '</pre></html>\n'),
  ]);
}

async function runProfile(name, target, directory) {
  const profile = profiles[name];
  const caseIds = [...new Set(profile.phases.flatMap(phase => phase.cycle))];
  const samples = [];
  const runStart = performance.now();
  const report = { profile: name, revision: process.env.GITHUB_SHA ?? process.env.LF_TEST_REVISION ?? null,
    contractVersion: '1.0.0', configuration: profile, evidence, startedAt: new Date().toISOString(),
    node: process.version, measurementHash: process.env.PERF_MEASUREMENT_HASH ?? null,
    runner: { os: process.env.RUNNER_OS, arch: process.env.RUNNER_ARCH, image: process.env.ImageOS },
    durationMs: null, smoke: {}, phases: {}, verdict: 'pass' };
  let stage = 'setup';
  try {
    const fixture = await prepare(client(target), caseIds);
    stage = 'smoke';
    for (const id of caseIds) {
      const result = await runJourney('smoke', id, 0, target, fixture, samples, runStart);
      report.smoke[id] = result.ok ? 'pass' : result.error;
    }
    if (Object.values(report.smoke).some(status => status !== 'pass')) {
      report.verdict = 'smoke_failure';
      return report;
    }

    stage = 'load';
    // A different data branch on each visit (e.g. with/without photos), shared across phases.
    const indexes = new Map();
    let pressureStopped = false;
    for (const phase of profile.phases) {
      if (pressureStopped && phase.name !== 'recovery') {
        report.phases[phase.name] = { verdict: 'skipped_after_stop' };
        continue;
      }
      const result = await runPhase(profile, phase, target, fixture, indexes, samples, runStart);
      report.phases[phase.name] = result;
      pressureStopped ||= Boolean(result.stopped);
    }
    if (profile.type === 'breakpoint') {
      const steps = Object.entries(report.phases).filter(([phase]) => phase.startsWith('step-'));
      report.capacity = {
        highestPassingRate: steps.filter(([, result]) => result.verdict === 'pass').at(-1)?.[1]
          .offeredJourneyStartsPerSec ?? null,
        firstNonPassingStep: steps.find(([, result]) => ['failure', 'insufficient'].includes(result.verdict))?.[0] ?? null,
      };
    }
    const verdicts = Object.values(report.phases).map(phase => phase.verdict);
    if (verdicts.includes('failure')) report.verdict = 'failure';
    else if (verdicts.includes('insufficient')) report.verdict = 'insufficient';
  } catch (error) {
    report.verdict = 'execution_failure';
    report.error = { stage, reason: safeError(error) };
  } finally {
    report.durationMs = round(performance.now() - runStart);
    await writeReport(directory, report, samples);
  }
  return report;
}

async function main([selection, directory]) {
  validateConfiguration();
  if (selection === '--check-config') return;
  check(directory && selection, 'usage_node_run.mjs_<suite-or-profile>_<results-directory>');
  const names = Object.hasOwn(suites, selection) ? suites[selection] : Object.hasOwn(profiles, selection) ? [selection] : [];
  check(names.length, 'unknown_suite_or_profile');
  const target = endpoints();
  for (const name of names) {
    const report = await runProfile(name, target, join(directory, name));
    console.log(name + ' ' + report.verdict);
    if (report.verdict !== 'pass') process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(safeError(error));
    process.exitCode = 1;
  });
}
