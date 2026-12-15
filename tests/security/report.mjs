import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { cases, criteria, http } from './check-scope.mjs';

export function summarize(rows) {
  const passed = rows.filter(c=>c.status==='passed').length;
  const failed = rows.filter(c=>c.status==='failed').length;
  const applicable = rows.filter(c=>c.status!=='na').length;
  const ran = passed + failed;
  const status = failed ? 'failed' : !applicable ? 'na' : ran < applicable ? 'not-run' : 'passed';
  return {status,applicable,ran,passed,failed};
}
export function report(dir,metadata) {
  const results = new Map();
  for (const line of readFileSync(process.env.LF_RESULTS,'utf8').split('\n').filter(Boolean)) {
    const {caseId,status} = JSON.parse(line);
    assert(cases.has(caseId) && !results.has(caseId) && ['passed','failed'].includes(status),caseId);
    results.set(caseId,status);
  }
  const rows = [...cases.values()].map(c=>({...c,status:c.reason?'na':results.get(c.caseId)??'not-run'}));
  const group = key => Object.fromEntries(Object.entries(Object.groupBy(rows,c=>c[key])).map(([k,v])=>[k,summarize(v)]));
  const summary = {...metadata, inventory:{checked:rows.filter(c=>c.runner==='inventory'&&c.status==='passed').length,total:http},
    total:summarize(rows), criteria:Object.fromEntries(Object.entries(group('criterion')).sort()), flows:group('flow'), surfaces:group('surface')};
  const lines = ['# Security regression',metadata.commit+' · '+metadata.environment,
    'HTTP inventory '+summary.inventory.checked+'/'+http,'','| Scope | Status | Run / applicable | Passed / run |','|---|---|---:|---:|'];
  for (const [name,s] of Object.entries({Total:summary.total,...summary.criteria,...summary.flows})) {
    lines.push(`| ${name} | ${s.status} | ${s.ran}/${s.applicable} | ${s.passed}/${s.ran} |`);
  }
  const pending = rows.filter(c=>c.status==='not-run' || c.status==='failed');
  if (pending.length) {
    lines.push('', '## Outstanding cases', '', '| Case | Criterion | Runner | Status | Expected |',
      '|---|---|---|---|---|');
    for (const c of pending) lines.push(`| ${c.caseId} | ${c.criterion} | ${c.runner} | ${c.status} | ${c.expected} |`);
  }
  const md = lines.join('\n')+'\n';
  writeFileSync(dir+'/summary.md',md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);
  console.log(md);
  writeFileSync(dir+'/report.json',JSON.stringify({summary,criteria,cases:rows},null,2));
  const missing = rows.filter(c=>c.status==='not-run' && ['integration','inventory','semgrep','unit'].includes(c.runner));
  if (missing.length) console.error('Missing CI evidence',missing.map(c=>c.caseId));
  return !missing.length && !summary.total.failed && (!metadata.strict || summary.total.status==='passed');
}
