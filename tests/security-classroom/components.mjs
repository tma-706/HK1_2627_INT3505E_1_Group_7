import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const specifications = JSON.parse(readFileSync('/tmp/components.json', 'utf8'));
const results = [];
for (const [id, filename, name] of specifications) {
  const pattern = '^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$';
  const child = spawnSync(process.execPath, [
    '--test', '--test-reporter=tap', '--test-name-pattern=' + pattern, '/app/tests/' + filename,
  ], { encoding: 'utf8', timeout: 15_000 });

  const matches = (child.stdout ?? '').split('\n').filter(line =>
    line.replace(/^(?:not )?ok \d+ - /, '') === name,
  );
  const witness = matches.length === 1 ? matches[0] : '';
  const moduleError = child.stdout?.match(/# Error \[(ERR_[A-Z_]+)\]/)?.[1];
  const passed = witness.startsWith('ok ') && child.status === 0;
  const failed = witness.startsWith('not ok ') && child.status === 1;
  results.push({
    id, filename, name, result: passed ? 'pass' : failed ? 'check failed' : 'invalid',
    runner_exit: child.status, named_assertion_observed: Boolean(witness),
    ...((child.error || moduleError) && { runner_error: child.error?.code ?? moduleError }),
    ...(failed && { diagnostic: 'Named assertion failed in the isolated application component' }),
  });
}
console.log(JSON.stringify(results, null, 2));
