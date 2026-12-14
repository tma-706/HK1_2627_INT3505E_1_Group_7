import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const resultsDirectory = path.join(repositoryRoot, 'test-results');
const junitPath = path.join(resultsDirectory, 'core-api.integration.junit.xml');
const reportPath = path.join(resultsDirectory, 'integration-test-report.md');

await mkdir(resultsDirectory, { recursive: true });

let xml = '';
try {
  xml = await readFile(junitPath, 'utf8');
} catch {
  // A build or database setup failure can prevent tests from starting.
}

function commentMetric(name) {
  const match = xml.match(new RegExp(`<!--\\s*${name}\\s+([0-9]+(?:\\.[0-9]+)?)\\s*-->`, 'i'));
  return match ? Number(match[1]) : null;
}

function attribute(source, name) {
  const match = source.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&') : '';
}

const cases = [...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)]
  .map((match) => ({
    attributes: match[1],
    name: attribute(match[1], 'name') || '(unnamed test)',
    body: match[2] || '',
  }));

// Count concrete JUnit testcases, not Node's aggregate comments (which also
// count the parent suite wrapper around nested subtests).
const tests = cases.length;
const failures = cases.filter(({ attributes, body }) =>
  /\bfailure=/.test(attributes) || /<(?:failure|error)\b/.test(body)).length;
const skipped = cases.filter(({ attributes, body }) =>
  /\bdisabled="true"/.test(attributes) || /<skipped\b/.test(body)).length;
const passed = Math.max(tests - failures - skipped, 0);
const cancelled = commentMetric('cancelled') ?? 0;
const todo = commentMetric('todo') ?? 0;
const durationMs = commentMetric('duration_ms');
const setupFailure = !xml || tests === 0;
const result = setupFailure ? 'NOT EXECUTED' : failures > 0 ? 'FAILED' : cancelled > 0 ? 'INCOMPLETE' : skipped > 0 ? 'PASSED WITH SKIPS' : 'PASSED';

const buildOutcome = process.env.CI_BUILD_OUTCOME || 'not run';
const databaseOutcome = process.env.CI_DATABASE_OUTCOME || 'not run';
const testOutcome = process.env.CI_TEST_OUTCOME || 'not run';
const repository = process.env.CI_REPOSITORY || 'local execution';
const ref = process.env.CI_REF || 'local';
const sha = process.env.CI_SHA || 'not available';
const server = process.env.CI_SERVER_URL || 'https://github.com';
const runId = process.env.CI_RUN_ID;
const attempt = process.env.CI_RUN_ATTEMPT || '1';
const runUrl = runId && process.env.CI_REPOSITORY
  ? `${server}/${repository}/actions/runs/${runId}/attempts/${attempt}`
  : '';
const generatedAt = new Date().toISOString();

const caseRows = cases.length
  ? cases.map(({ name, body, attributes }) => {
      const status = /\bfailure=/.test(attributes) || /<(?:failure|error)\b/.test(body)
        ? 'FAIL'
        : /\bdisabled="true"/.test(attributes) || /<skipped\b/.test(body)
          ? 'SKIP'
          : 'PASS';
      return `| ${name.replaceAll('|', '\\|')} | ${status} |`;
    }).join('\n')
  : '| No test cases were reported. Check the build/database setup and runner logs. | NOT EXECUTED |';

const report = `# Sprint 3 – Core API Integration Test Report

## 1. Execution summary

| Field | Value |
|---|---|
| Overall result | **${result}** |
| Repository | ${repository} |
| Branch / ref | ${ref} |
| Commit | \`${sha}\` |
| Generated at (UTC) | ${generatedAt} |
| Build step | ${buildOutcome} |
| Database initialization | ${databaseOutcome} |
| Test runner step | ${testOutcome} |
| Total test cases | ${tests} |
| Passed | ${passed} |
| Failed | ${failures} |
| Skipped | ${skipped} |
| Cancelled | ${cancelled} |
| Todo | ${todo} |
| Duration (ms) | ${durationMs ?? 'not available'} |
${runUrl ? `| GitHub Actions run | [Open workflow run](${runUrl}) |\n` : ''}

${setupFailure ? '> **Execution note:** The integration tests did not produce a JUnit test result. Check whether the Core build or disposable PostgreSQL initialization failed before the test runner started.\n' : failures > 0 ? '> **Execution note:** One or more integration test cases failed. Open the JUnit artifact and workflow logs for assertion details.\n' : '> All reported integration test cases passed in this CI run.\n'}

## 2. Test case results

| Test case | Result |
|---|---|
${caseRows}

## 3. Test environment

- Runtime: Node.js 22.
- API: compiled Sprint 3 Core API, started as a child process by the test suite.
- HTTP layer: requests sent to the locally started Fastify REST API.
- Database: disposable PostgreSQL 16 service initialized from \`db/init-local.sql\`.
- Database access: separate Core reader and identity roles; a local administrator connection is used only for OTP retrieval and the ready-photo fixture.
- External integrations: matching, OCR/redaction, image worker and external media storage are disabled or represented by controlled test fixtures for this suite.

## 4. Scope and limitations

The suite verifies Sprint 3 identity/session flows, Lost and Found post publication and visibility, privacy boundaries, feed dismissal, claims and decisions, participant-only conversations, messaging, two-party handover, match cancellation and notification-outbox persistence.

The suite does **not** prove real Supabase/S3 uploads, image-redaction/OCR processing, external document or SigLIP matching services, third-party email delivery, Google OAuth, or Android UI behavior. Those require separate service/device integration suites.

## 5. Artifacts

The CI workflow uploads this Markdown report and the JUnit XML file as the **core-api-integration-report** artifact (30-day retention). The Markdown summary is also published in the GitHub Actions run summary.
`;

await writeFile(reportPath, report, 'utf8');
console.log(`Wrote ${reportPath} (${result}; ${tests} tests, ${failures} failures).`);
