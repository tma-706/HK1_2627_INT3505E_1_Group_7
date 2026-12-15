import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { report } from './report.mjs';
import { record } from './results.mjs';

const dir = 'security-results';
mkdirSync(dir,{recursive:true});
process.env.LF_RESULTS = dir+'/evidence.jsonl';
writeFileSync(process.env.LF_RESULTS,'');
const steps = {};
function run(name,command,...args) {
  const result = spawnSync(command,args,{stdio:'inherit'});
  steps[name] = result.status===0 ? 'passed':'failed';
  if (result.error) console.error(result.error.message);
  return result.status===0;
}
run('scope','node','tests/security/check-scope.mjs');
const rules = run('semgrep','sh','tests/security/semgrep/run.sh');
for (const id of ['tls-rule','redirect-rule']) record(id,rules?'passed':'failed');
if (run('build','npm','run','build','--prefix','apps/core')) {
  const temp=mkdtempSync(join(tmpdir(),'lf-zap-'));
  process.env.LF_ZAP_DIR=temp;
  try {
    run('services','python3','-B','tests/security/integration/services.py');
    run('routes','node','tests/security/integration/routes.mjs');
    run('deployment','node','tests/security/integration/deployment.mjs');
    run('storage','node','tests/security/integration/storage.mjs');
    run('media','node','tests/security/integration/media.mjs');
    run('xss','node','tests/security/integration/xss.mjs');
    run('share','node','tests/security/integration/share.mjs');
    run('adapters','node','tests/security/integration/adapters.mjs');
    run('unit','node','--test','tests/security/report.test.mjs','tests/security/zap/staging.test.mjs','tests/regression/documents/core-worker.test.mjs','tests/regression/documents/preview.test.cjs','tests/unit/*.mjs','tests/unit/*/*.mjs');
    process.env.LF_SECURITY_SUITE = '1';
    run('postgres','sh','tests/integration/workflow/run.sh');
    run('passive-zap','node','tests/security/zap/scan.mjs');
    if (process.env.LF_STAGING_HAR) {
      process.env.LF_ZAP_DIR=mkdtempSync(join(temp,'gateway-'));
      run('gateway-zap','node','tests/security/zap/scan.mjs','--gateway');
    }
  } finally {
    delete process.env.LF_ZAP_DIR;
    rmSync(temp,{recursive:true,force:true});
  }
}
const ok = report(dir,{
  commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  environment:process.env.GITHUB_ACTIONS?'github-hosted':'local',
  evidence:'evidence.jsonl',strict:process.argv.includes('--strict'),steps,
});
if (!ok || Object.values(steps).includes('failed')) process.exitCode=1;
