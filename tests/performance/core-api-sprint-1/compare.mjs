import { appendFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const minBaselineRuns = 3;
const phaseNames = ['window-1', 'window-2', 'window-3'];

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function metricMedian(report, caseId, metric) {
  const values = phaseNames.map(name => report.phases?.[name]?.cases?.[caseId]?.[metric]);
  if (!values.every(value => value?.successes >= report.configuration?.minSuccessfulJourneys && Number.isFinite(value.p95Ms))) return null;
  return median(values.map(value => value.p95Ms));
}

function comparable(current, baseline) {
  return baseline?.profile === current.profile && baseline.verdict === 'pass'
    && baseline.measurementHash === current.measurementHash
    && baseline.node === current.node
    && ['os', 'arch', 'image'].every(key => baseline.runner?.[key] === current.runner[key]);
}

export function compareLatency(current, history) {
  const matching = history.filter(report => comparable(current, report));
  const measurements = [];
  for (const [caseId, metrics] of Object.entries(current.phases['window-1'].cases)) {
    for (const metric of Object.keys(metrics)) {
      const currentMs = metricMedian(current, caseId, metric);
      if (currentMs === null) continue;
      const values = matching.map(report => metricMedian(report, caseId, metric)).filter(value => value !== null);
      if (values.length < minBaselineRuns) {
        measurements.push({ caseId, metric, currentMs, baselineRuns: values.length });
        continue;
      }
      const baselineMs = median(values);
      const upperMs = Math.max(...values) + Math.max(5, baselineMs * 0.25);
      measurements.push({ caseId, metric, currentMs, baselineMs, upperMs, baselineRuns: values.length,
        warning: currentMs > upperMs });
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
    const files = await readdir(directory, { recursive: true });
    const summary = files.find(name => name.endsWith('discovery-volume/summary.json'));
    if (summary) {
      try {
        history.push(await readReport(join(directory, summary)));
      } catch {
        console.log('::warning title=Core API baseline unavailable::An archived report could not be read');
      }
    }
  }

  const measurements = compareLatency(current, history);
  const rows = measurements.map(({ caseId, metric, currentMs, baselineMs, upperMs, baselineRuns, warning }) => {
    const name = caseId + ' / ' + metric;
    if (warning) console.log('::warning title=Core API latency drift::' + name + ' ' + currentMs + ' ms');
    const baseline = baselineMs === undefined
      ? `${baselineRuns}/${minBaselineRuns} baseline runs available`
      : `baseline median ${baselineMs.toFixed(2)} ms, warning above ${upperMs.toFixed(2)} ms (${baselineRuns} runs)`;
    return `- \`${name}\` · ${currentMs.toFixed(2)} ms · ${baseline}${warning ? ' · **warning**' : ''}`;
  });
  const summary = ['## Core API latency', '', 'Median p95 across three load windows.', '', ...rows, ''].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  console.log(summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
