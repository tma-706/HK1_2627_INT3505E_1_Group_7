import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { suites } from './workloads.mjs';

const { GITHUB_SHA: revision, PERF_RESULTS: directory, PERF_SUITE: suite } = process.env;
assert.ok(revision && directory && Object.hasOwn(suites, suite), 'Invalid performance evidence configuration');

for (const profile of suites[suite]) {
  const report = join(directory, profile);
  try {
    const summary = JSON.parse(await readFile(join(report, 'summary.json'), 'utf8'));
    assert.ok(summary.revision === revision && summary.profile === profile && summary.verdict === 'pass');
    for (const name of ['samples.csv', 'report.html']) {
      assert.ok((await stat(join(report, name))).size > 0);
    }
  } catch {
    throw new Error(`Missing or invalid performance evidence for ${profile}`);
  }
}
