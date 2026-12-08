import { appendFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { profiles, signals } from './workloads.mjs';

const minBaselineRuns = 3;
const phaseNames = ['window-1', 'window-2', 'window-3'];

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function windowP95s(report, caseId, metric) {
  const values = phaseNames.map(name => report.phases?.[name]?.cases?.[caseId]?.[metric]);
  if (!values.every(value => value?.successes >= report.configuration?.minSuccessfulJourneys && Number.isFinite(value.p95Ms))) return null;
  return values.map(value => value.p95Ms);
}

function comparable(current, baseline) {
  return baseline?.profile === current.profile && baseline.verdict === 'pass'
    && Boolean(current.measurementHash) && baseline.measurementHash === current.measurementHash
    && baseline.node === current.node
    && ['os', 'arch', 'image'].every(key => baseline.runner?.[key] === current.runner[key]);
}

export function compareLatency(current, history) {
  const matching = history.filter(report => comparable(current, report));
  const measurements = [];
  for (const [caseId, metrics] of Object.entries(current.phases['window-1'].cases)) {
    for (const metric of Object.keys(metrics)) {
      const windows = windowP95s(current, caseId, metric);
      if (!windows) continue;
      const currentMs = median(windows);
      const values = matching.map(report => windowP95s(report, caseId, metric)).filter(Boolean).map(median);
      if (values.length < minBaselineRuns) {
        measurements.push({ caseId, metric, windows, currentMs, baselineRuns: values.length, verdict: 'collecting' });
        continue;
      }
      const baselineMs = median(values);
      const upperMs = Math.max(...values) + Math.max(5, baselineMs * 0.25);
      const warning = currentMs > upperMs;
      const required = metric === 'journey' || signals[caseId]?.includes(metric);
      let verdict = warning ? 'warning' : 'pass';
      if (required && windows.every(ms => ms > upperMs)) verdict = 'regression';
      measurements.push({ caseId, metric, windows, currentMs, baselineMs, upperMs, baselineRuns: values.length,
        warning, verdict });
    }
  }
  return measurements;
}

async function readReport(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function main([currentPath, baselinePath]) {
  const current = await readReport(currentPath);
  const history = [];
  for (const run of await readdir(baselinePath, { withFileTypes: true })) {
    if (!run.isDirectory()) continue;
    const directory = join(baselinePath, run.name);
    history.push(await readReport(join(directory, 'discovery-volume', 'summary.json')));
  }

  if (!current.measurementHash || current.verdict !== 'pass') throw new Error('Missing valid latency run');
  for (const id of profiles['discovery-volume'].phases[0].cycle) {
    for (const metric of ['journey', ...signals[id]]) {
      if (!windowP95s(current, id, metric)) throw new Error('Insufficient latency samples for ' + id + '/' + metric);
    }
  }
  const measurements = compareLatency(current, history);
  const regression = measurements.some(row => row.verdict === 'regression');
  await writeFile(join(dirname(currentPath), 'latency-comparison.json'), JSON.stringify(measurements, null, 2) + '\n');
  const rows = measurements.map(({ caseId, metric, currentMs, baselineMs, upperMs, baselineRuns, verdict }) => {
    const name = caseId + ' / ' + metric;
    if (verdict === 'warning' || verdict === 'regression') {
      const level = verdict === 'regression' ? 'error' : 'warning';
      console.log('::' + level + ' title=Core API latency drift::' + name + ' ' + currentMs + ' ms');
    }
    const baseline = baselineMs === undefined
      ? `${baselineRuns}/${minBaselineRuns} baseline runs available`
      : `baseline median ${baselineMs.toFixed(2)} ms, warning above ${upperMs.toFixed(2)} ms (${baselineRuns} runs)`;
    return `- \`${name}\` · ${currentMs.toFixed(2)} ms · ${baseline} · **${verdict}**`;
  });
  const summary = ['## Core API latency', '', 'Median p95 across three load windows.', '', ...rows, ''].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  console.log(summary);
  if (regression) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
