import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../', import.meta.url));
const scratch = join(root, '.local', 'contract');
mkdirSync(scratch, { recursive: true });
const work = mkdtempSync(join(scratch, 'lint-'));

function run(entry, args) {
  const result = spawnSync(process.execPath, [require.resolve(entry), ...args], {
    cwd: root, stdio: 'inherit', shell: false,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

let status = 1;
try {
  const bundled = join(work, 'openapi.json');
  // Resolve the split Path Items and canonicalize component references before linting.
  // A failed bundle must stop the check, never fall back to a previous generated file.
  status = run('@redocly/cli/bin/cli.js', [
    'bundle', 'docs/api/core/v1/openapi.yaml', '--output', bundled,
  ]);
  if (status === 0) status = run('@stoplight/spectral-cli/dist/index.js', [
    'lint', bundled, '--ruleset', join(root, 'tests/contract/spectral/.spectral.yaml'),
    '--fail-severity', 'warn', ...process.argv.slice(2),
  ]);
} catch (error) {
  console.error(error.message);
  status = 1;
} finally {
  // Remove only the temporary directory created directly inside the known scratch root.
  if (dirname(work) === scratch) rmSync(work, { recursive: true, force: true });
}
process.exitCode = status;
