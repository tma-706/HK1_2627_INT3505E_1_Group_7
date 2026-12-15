import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { yaml } from '../contract.mjs';
import { verify } from '../results.mjs';
import { checkTraffic } from './checks.mjs';

export async function inspect(dir,rows) {
  const read=name=>JSON.parse(readFileSync(dir+'/'+name,'utf8'));
  const report=read('passive.json');
  const routes=new Map();
  for (const [id,s] of Object.entries(yaml('surfaces'))) {
    if (s.route || id.startsWith('core ')) {
      const route=s.route??id.slice(5);
      routes.set(route.replace(/\{\w+\}/g,'{}'),route);
    }
  }
  const routeOf=r=>routes.get(r.method+' '+r.route.replace(/:\w+/g,'{}'));
  const sentinel='/api/_security_tool_selfcheck';
  const seen=new Set();
  const evidence=[];
  const targets=new Map();
  for (const {request,response} of read('received.har').log.entries) {
    if (!response.status) continue; // Synthetic site-tree parents.
    const url=new URL(request.url);
    assert.ok(url.origin==='https://core.test');
    if (url.pathname===sentinel) continue;
    const id=request.headers.find(h=>h.name.toLowerCase()==='x-fixture-id')?.value;
    const r=rows[id];
    assert.ok(r && !seen.has(id) && routeOf(r),'Unexpected transaction');
    assert.ok(request.method===r.method && url.pathname===new URL(r.url,url.origin).pathname &&
      response.status===r.status,'ZAP history mismatch');
    seen.add(id);
    targets.set(r.method+' '+url.pathname,routeOf(r));
    evidence.push({id,fixture:r.fixture,route:routeOf(r),status:r.status});
  }
  const covered=new Set(evidence.map(e=>e.route));
  let control=false;
  const findings=[];
  for (const site of report.site) for (const alert of site.alerts) {
    const affected=new Set();
    let count=0;
    for (const item of alert.instances) {
      const url=new URL(item.uri);
      assert.ok(url.origin==='https://core.test');
      if (url.pathname===sentinel) {
        if (alert.pluginid==='10010') control=true;
        continue;
      }
      const route=targets.get(item.method+' '+url.pathname);
      assert.ok(route,'Unmatched alert');
      affected.add(route);
      count++;
    }
    if (count) findings.push({rule:alert.pluginid,name:alert.name,risk:Number(alert.riskcode),count,routes:[...affected].sort()});
  }
  const levels=['Informational','Low','Medium','High'];
  const summary=['## Passive ZAP '+report['@version']+' · offline HAR',
    seen.size+'/'+rows.length+' transactions · '+covered.size+'/'+routes.size+' Core routes',
    '', '| Rule | Risk | Reported instances |','|---|---|---:|',
    ...findings.map(f=>'| '+f.rule+' '+f.name+' | '+levels[f.risk]+' | '+f.count+' |'),''].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  writeFileSync('security-results/zap.json',JSON.stringify({version:report['@version'],control,
    captured:rows.length,received:seen.size,covered:covered.size,total:routes.size,findings,evidence},null,2));
  await verify('zap/history',()=>{
    assert.ok(control,'Missing passive scanner control');
    assert.equal(seen.size,rows.length);
    assert.equal(covered.size,routes.size);
  });
  await checkTraffic(rows);
  await verify('zap/header-regression',()=>{
    for (const f of findings) assert.ok(!['10055','10035','10021'].includes(String(f.rule)),f.name);
  });
  await verify('zap/risk',()=>assert.ok(findings.every(f=>f.risk>=0 && f.risk<3),'Review High alerts'));
}
