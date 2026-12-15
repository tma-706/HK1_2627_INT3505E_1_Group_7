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
  // The build, database initialization or test runner may fail before JUnit is written.
}

function decodeXml(value = '') {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function attributes(source = '') {
  const result = {};
  for (const match of source.matchAll(/([A-Za-z_:][\w:.-]*)="([\s\S]*?)"/g)) {
    result[match[1]] = decodeXml(match[2]);
  }
  return result;
}

function commentMetric(name) {
  const match = xml.match(new RegExp(`<!--\\s*${name}\\s+([0-9]+(?:\\.[0-9]+)?)\\s*-->`, 'i'));
  return match ? Number(match[1]) : null;
}

function cleanText(value = '') {
  return decodeXml(value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function markdownCell(value = '') {
  return String(value).replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ').trim();
}

const cases = [...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)]
  .map(match => {
    const attrs = attributes(match[1]);
    const body = match[2] ?? '';
    const failureTag = body.match(/<(failure|error)\b([^>]*)>/i);
    const skipTag = body.match(/<skipped\b([^>]*)\/?\s*>/i);
    const isFailure = Boolean(failureTag);
    const isSkipped = !isFailure && (Boolean(skipTag) || attrs.disabled === 'true');
    const failureAttrs = failureTag ? attributes(failureTag[2]) : {};
    const skipAttrs = skipTag ? attributes(skipTag[1]) : {};
    const rawDetail = failureTag
      ? (body.split(failureTag[0])[1] ?? '').split(/<\/(?:failure|error)>/i)[0]
      : '';
    const detail = cleanText(failureAttrs.message || rawDetail || failureAttrs.type || 'No failure detail was provided.');
    const timeSeconds = Number(attrs.time);
    return {
      name: attrs.name || '(unnamed test)',
      suite: attrs.classname || attrs.className || 'Core API integration',
      status: isFailure ? 'FAIL' : isSkipped ? 'SKIP' : 'PASS',
      durationMs: Number.isFinite(timeSeconds) ? Math.round(timeSeconds * 1000) : null,
      detail: isFailure ? detail.slice(0, 800) : '',
      skipReason: isSkipped ? cleanText(skipAttrs.message || 'Skipped by the test runner.') : '',
    };
  });

const tests = cases.length;
const failures = cases.filter(item => item.status === 'FAIL').length;
const skipped = cases.filter(item => item.status === 'SKIP').length;
const passed = cases.filter(item => item.status === 'PASS').length;
const cancelled = commentMetric('cancelled') ?? 0;
const todo = commentMetric('todo') ?? 0;
const junitDurationMs = commentMetric('duration_ms');
const caseDurationMs = cases.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
const durationMs = junitDurationMs ?? (caseDurationMs || null);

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

const prerequisiteFailed = ['failure', 'cancelled'].includes(buildOutcome) ||
  ['failure', 'cancelled'].includes(databaseOutcome);
const noTestResults = !xml || tests === 0;
let result;
if (prerequisiteFailed) result = 'BLOCKED';
else if (failures > 0 || (testOutcome === 'failure' && !noTestResults)) result = 'FAILED';
else if (noTestResults || ['skipped', 'cancelled'].includes(testOutcome)) result = 'NOT EXECUTED';
else if (cancelled > 0 || todo > 0) result = 'INCOMPLETE';
else if (skipped > 0) result = 'PASSED WITH SKIPS';
else if (testOutcome === 'success') result = 'PASSED';
else result = 'INCOMPLETE';

const caseRows = cases.length
  ? cases.map(item => `| ${markdownCell(item.suite)} | ${markdownCell(item.name)} | ${item.status} | ${item.durationMs ?? '—'} |`).join('\n')
  : '| — | No test cases were reported. Inspect build, database initialization and runner logs. | NOT EXECUTED | — |';

const failureDetails = cases.filter(item => item.status === 'FAIL').map(item =>
  `### ${markdownCell(item.name)}\n\n- **Nhóm:** ${markdownCell(item.suite)}\n- **Chi tiết:** ${markdownCell(item.detail || 'Không có thông tin lỗi trong JUnit XML.')}`)
  .join('\n\n');
const skippedDetails = cases.filter(item => item.status === 'SKIP').map(item =>
  `- **${markdownCell(item.name)}:** ${markdownCell(item.skipReason)}`)
  .join('\n');
const successRate = tests ? `${Math.round((passed / tests) * 100)}%` : 'not available';

const executionNote = prerequisiteFailed
  ? '> **Kết luận:** Bộ kiểm thử bị chặn trước hoặc trong bước chuẩn bị môi trường. Không được xem lần chạy này là đạt.'
  : noTestResults
    ? '> **Kết luận:** Không có testcase JUnit được ghi nhận. Cần kiểm tra lỗi khởi động runner hoặc lỗi cấu hình trước khi kết luận chất lượng.'
    : failures > 0 || testOutcome === 'failure'
      ? '> **Kết luận:** Có testcase thất bại hoặc tiến trình kiểm thử kết thúc với lỗi. Xem chi tiết bên dưới và log của GitHub Actions.'
      : cancelled > 0 || todo > 0
        ? '> **Kết luận:** Có testcase bị hủy hoặc đang ở trạng thái chưa hoàn thiện. Không nên coi bộ kiểm thử là hoàn tất.'
        : skipped > 0
          ? '> **Kết luận:** Các testcase đã chạy đều không thất bại, nhưng có testcase bị bỏ qua. Cần xem xét lý do bỏ qua.'
          : '> Tất cả testcase được ghi nhận trong JUnit đều đạt.';

const report = `# Sprint 3 – Core API Integration Test Report

## 1. Kết quả tổng quan

| Trường | Giá trị |
|---|---|
| Kết quả tổng thể | **${result}** |
| Repository | ${repository} |
| Nhánh / ref | ${ref} |
| Commit | \`${sha}\` |
| Thời điểm tạo báo cáo (UTC) | ${generatedAt} |
| Build | ${buildOutcome} |
| Khởi tạo database | ${databaseOutcome} |
| Chạy integration test | ${testOutcome} |
| Tổng số testcase | ${tests} |
| Passed | ${passed} |
| Failed | ${failures} |
| Skipped | ${skipped} |
| Cancelled | ${cancelled} |
| Todo | ${todo} |
| Tỷ lệ Passed / tổng testcase | ${successRate} |
| Thời gian (ms) | ${durationMs ?? 'not available'} |
${runUrl ? `| GitHub Actions run | [Mở workflow run](${runUrl}) |\n` : ''}

${executionNote}

## 2. Kết quả từng testcase

| Nhóm kiểm thử | Test case | Kết quả | Thời gian (ms) |
|---|---|---|---:|
${caseRows}

${failureDetails ? `## 3. Chi tiết testcase thất bại\n\n${failureDetails}\n\n` : ''}${skippedDetails ? `## ${failureDetails ? 4 : 3}. Testcase bị bỏ qua\n\n${skippedDetails}\n\n` : ''}## ${failureDetails && skippedDetails ? 5 : failureDetails || skippedDetails ? 4 : 3}. Môi trường và phạm vi kiểm thử

- Runtime: Node.js 22.
- API: Core API đã biên dịch, được khởi chạy dưới dạng tiến trình con của test runner.
- HTTP: Các request được gửi tới Fastify REST API chạy cục bộ trên loopback.
- Database: PostgreSQL 16 dùng riêng cho CI; schema được khởi tạo từ \`db/init-local.sql\`.
- Database roles: Core reader và identity role sử dụng thông tin đăng nhập tách biệt; tài khoản quản trị chỉ dùng cho fixture, OTP test và truy vấn xác minh.
- Kiểm thử: Tài khoản và dữ liệu có định danh riêng theo từng lần chạy.

### Phạm vi đã kiểm tra

Xác thực và phiên đăng nhập; hồ sơ người dùng; quyền sở hữu bản nháp; tạo và xuất bản bài Lost/Found; bảo vệ thông tin riêng tư; lọc và phân trang feed; claim và quyết định claim; kiểm thử request đồng thời; cuộc trò chuyện và tin nhắn; hủy ghép cặp; bàn giao; lưu ý định thông báo vào outbox; đồng bộ trạng thái dữ liệu giữa API và PostgreSQL.

### Giới hạn

Bộ kiểm thử này không chứng minh việc gửi email/SMS thực tế, xác thực Google OAuth với nhà cung cấp thật, tải ảnh lên Supabase/S3 thật, xử lý OCR/redaction bằng dịch vụ bên ngoài, matching bằng mô hình SigLIP thật hoặc hành vi giao diện Android. Các phần này cần bộ kiểm thử dịch vụ/thiết bị riêng. Fixture ảnh có trạng thái \`ready\` chỉ dùng để kiểm thử các luồng nghiệp vụ phía sau bước xử lý ảnh.

## ${failureDetails || skippedDetails ? (failureDetails && skippedDetails ? 6 : 5) : 4}. Artifact

Workflow lưu báo cáo Markdown, JUnit XML và log khởi động Core API trong artifact \`core-api-integration-report\`. Artifact được giữ trong 30 ngày.
`;

await writeFile(reportPath, report, 'utf8');
console.log(`Wrote ${reportPath} (${result}; ${tests} tests, ${failures} failures, ${skipped} skipped).`);
