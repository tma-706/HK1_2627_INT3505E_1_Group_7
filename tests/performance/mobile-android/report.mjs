import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { summarize } from '../core-api-sprint-1/run.mjs';

const [, , directory, expected] = process.argv;
const required = Number(expected);
const log = await readFile(join(directory, 'instrumentation.log'), 'utf8');
const ids = ['uc04-name', 'uc04-photo', 'uc04-name-photo', 'uc08-first-page'];
const rows = [...log.matchAll(/^INSTRUMENTATION_STATUS: lf_mobile_perf=([a-z0-9-]+),(\d+),(\d+(?:\.\d+)?)\r?$/gm)]
  .map(([, journey, index, ms]) => ({ journey, index: Number(index), ms: Number(ms) }));
const metrics = Object.fromEntries(ids.map(id => {
  const measurements = rows.filter(row => row.journey === id && row.index > 0);
  const indexes = measurements.map(row => row.index).sort((left, right) => left - right);
  return [id, {
    valid: indexes.length === required && indexes.every((index, position) => index === position + 1),
    ...summarize(measurements.map(row => ({ ...row, ok: true }))),
  }];
}));
const runnerPassed = /(?:^|\n)OK \(1 test\)\r?(?:\n|$)/.test(log);
const anrLog = await readFile(join(directory, 'android-anr.log'), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
});
const appAnrs = anrLog.split('\n').filter(line => /am_anr\s*:.*[, ]vn\.campus\.lostfound(?:\.test)?,/.test(line)).length;
const verdict = runnerPassed && appAnrs === 0 && Object.values(metrics).every(metric => metric.valid) ? 'pass' : 'failure';
const result = { verdict, revision: process.env.GITHUB_SHA ?? null, expectedPerJourney: required, runnerPassed, appAnrs, metrics };
await writeFile(join(directory, 'summary.json'), JSON.stringify(result, null, 2) + '\n');
await writeFile(join(directory, 'samples.csv'), 'journey,index,ms,warmup\n'
  + rows.map(row => [row.journey, row.index, row.ms, row.index === 0].join(',')).join('\n') + '\n');

const lines = [
  '## Android Emulator performance',
  '',
  'Timing uses the emulator monotonic clock, from UI click to the expected rendered state.',
  'The first iteration is a warm-up. These measurements track changes on the CI emulator.',
  '',
  ...Object.entries(metrics).map(([id, metric]) =>
    `- ${id} · ${metric.successes}/${required} samples · p50 ${metric.p50Ms ?? '—'} ms · p95 ${metric.p95Ms ?? '—'} ms`),
  '',
  `Verdict: **${verdict}** · app ANRs: ${appAnrs}`,
  '',
];
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
console.log(lines.join('\n'));
if (verdict !== 'pass') process.exitCode = 1;
