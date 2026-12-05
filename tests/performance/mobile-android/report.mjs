import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { summarize } from '../core-api-sprint-1/run.mjs';

const [, , directory, expected, mode] = process.argv;
const required = Number(expected);
const offline = mode === '--offline';
const offlineCases = {
  'uc11-return-to-feed': 'UC11 · Bấm quay lại đến khi bảng tin hiện bài mẫu',
  'uc12-search-results': 'UC12 · Bấm Tìm đến khi hiện bài khớp từ khóa mới',
  'uc13-open-detail': 'UC13 · Bấm bài mẫu đến khi chi tiết tải xong và hiện nút Chia sẻ',
};
const ids = offline ? Object.keys(offlineCases) : ['uc04-name', 'uc04-photo', 'uc04-name-photo', 'uc08-first-page'];
const log = await readFile(join(directory, 'instrumentation.log'), 'utf8');
const rows = [...log.matchAll(/^INSTRUMENTATION_STATUS: lf_mobile_perf=([a-z0-9-]+),(\d+),(\d+(?:\.\d+)?)(?:,(ok|failed))?\r?$/gm)]
  .map(([, journey, index, ms, outcome]) => ({ journey, index: Number(index), ms: Number(ms), ok: outcome !== 'failed' }));
const metrics = Object.fromEntries(ids.map(id => {
  const measurements = rows.filter(row => row.journey === id && row.index > 0);
  const indexes = measurements.map(row => row.index).sort((left, right) => left - right);
  return [id, {
    valid: indexes.length === required && indexes.every((index, position) => index === position + 1)
      && measurements.every(row => row.ok),
    ...summarize(measurements),
  }];
}));
const runnerPassed = /(?:^|\n)OK \(1 test\)\r?(?:\n|$)/.test(log);
const anrLog = await readFile(join(directory, 'android-anr.log'), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
});
const packageName = offline ? 'vn.campus.lostfound.offline' : 'vn.campus.lostfound';
const anrPattern = new RegExp('am_anr\\s*:.*[, ]' + packageName.replaceAll('.', '\\.') + '(?:\\.test)?,');
const appAnrs = anrLog.split('\n').filter(line => anrPattern.test(line)).length;
const verdict = runnerPassed && appAnrs === 0 && Object.values(metrics).every(metric => metric.valid) ? 'pass' : 'failure';
const result = { verdict, revision: process.env.GITHUB_SHA ?? null, expectedPerJourney: required, runnerPassed, appAnrs, metrics };
await writeFile(join(directory, 'summary.json'), JSON.stringify(result, null, 2) + '\n');

function csv(samples) {
  const columns = offline ? 'journey,index,ms,warmup,ok' : 'journey,index,ms,warmup';
  return columns + '\n' + samples.map(row => {
    const values = [row.journey, row.index, row.ms, row.index === 0];
    return (offline ? [...values, row.ok] : values).join(',');
  }).join('\n') + '\n';
}

await writeFile(join(directory, 'samples.csv'), csv(rows));

function html(title, contents) {
  return `<!doctype html><html lang="vi"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
  <style>:root{color-scheme:light dark}main{font:1rem/1.6 system-ui;max-width:48rem;margin:2rem auto;padding:0 1rem}
  td,th{padding:.3rem .6rem;text-align:left}meter{width:12rem}</style>
  <main><h1>${title}</h1>${contents}</main></html>\n`;
}

if (offline) {
  await Promise.all(ids.map(async id => {
    const samples = rows.filter(row => row.journey === id);
    const measured = samples.filter(row => row.index > 0);
    const maximum = Math.max(1, ...measured.map(row => row.ms));
    const metric = metrics[id];
    const timeline = measured.map(row => `
      <tr><td>${row.index}</td><td>${row.ms.toFixed(2)}</td><td>${row.ok ? 'Đạt' : 'Lỗi'}</td>
      <td><meter aria-label="Độ trễ lượt ${row.index}" value="${row.ms}" max="${maximum}"></meter></td></tr>`).join('');
    const observations = measured.length ? `<table><thead><tr><th>Lượt</th><th>Độ trễ (ms)</th><th>Kết quả</th>
      <th>Độ trễ từng lượt (0–${maximum.toFixed(2)} ms)</th></tr></thead><tbody>${timeline}</tbody></table>`
      : '<p>Chưa ghi nhận mẫu đo cho case này. Xem log instrumentation.</p>';
    const body = `<p><a href="index.html">Mục lục</a> · <a href="${id}.csv">CSV của case</a></p>
      <p>Đạt ${metric.successes}/${required} mẫu · Lỗi ${metric.failures} · p50 ${metric.p50Ms ?? '—'} ms ·
      p95 ${metric.p95Ms ?? '—'} ms. Lượt khởi động chỉ có trong CSV.</p>${observations}`;
    await writeFile(join(directory, `${id}.csv`), csv(samples));
    await writeFile(join(directory, `${id}.html`), html(offlineCases[id], body));
  }));
  const links = ids.map(id => `<li><a href="${id}.html">${offlineCases[id]}</a></li>`).join('');
  const body = `<p>APK release staging trên Android emulator, dữ liệu SQLite offline.</p>
    <p>Kết quả: <strong>${verdict}</strong> · ANR của app: ${appAnrs}</p><ul>${links}</ul>
    <p><a href="summary.json">JSON</a> · <a href="samples.csv">CSV tổng</a> ·
    <a href="instrumentation.log">Log instrumentation</a> · <a href="android-build.txt">Cấu hình Android</a> ·
    <a href="apk-sha256.txt">SHA-256 của APK</a></p>`;
  await writeFile(join(directory, 'index.html'), html('Performance Mobile sau khi cài APK staging', body));
}

const lines = [
  offline ? '## Staging Mobile performance · Android emulator offline' : '## Android Emulator performance',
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
