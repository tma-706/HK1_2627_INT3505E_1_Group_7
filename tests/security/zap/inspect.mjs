import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { yaml } from '../contract.mjs';
import { verify } from '../results.mjs';
import { checkTraffic } from './checks.mjs';

export async function inspect(dir,rows,gateway=false) {
  const read=name=>JSON.parse(readFileSync(dir+'/'+name,'utf8'));
  const report=read('passive.json');
  const routes=new Map();
  const python=new Set();
  for (const [id,s] of Object.entries(yaml('surfaces'))) {
    if (/^(ocr|rapidfuzz|siglip) /.test(id)) {
      python.add(id);
      routes.set(id,id);
    } else if (s.route || id.startsWith('core ')) {
      const route=s.route??id.slice(5);
      routes.set(route.replace(/\{\w+\}/g,'{}'),route);
    }
  }
  const routeOf=r=>gateway ? r.method+' '+r.route : routes.get((['ocr','rapidfuzz','siglip'].includes(r.fixture)?r.fixture+' ':'')+r.method+' '+r.route.replace(/:\w+/g,'{}'));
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
    evidence.push({id,fixture:r.fixture,actor:r.actor,route:routeOf(r),status:r.status});
  }
  const covered=new Set(evidence.map(e=>e.route));
  const matrix=[...routes.values()].filter(route=>!gateway || !python.has(route)).sort().map(route=>{
    const events=evidence.filter(e=>e.route===route);
    const counts={};
    for (const {actor,status} of events) {
      const key=actor+' '+status;
      counts[key]=(counts[key]??0)+1;
    }
    return {route,service:python.has(route)?route.split(' ')[0]:'core',counts,
      success:events.some(e=>e.status>=200 && e.status<300)};
  });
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
  const total=matrix.length;
  const summary=['## Passive ZAP '+report['@version']+(gateway?' · staging archive':' · synthetic fixtures'),
    seen.size+'/'+rows.length+' transactions · '+covered.size+'/'+total+' routes · '+matrix.filter(m=>m.success).length+' with 2xx',
    '', '| Rule | Risk | Reported instances |','|---|---|---:|',
    ...findings.map(f=>'| '+f.rule+' '+f.name+' | '+levels[f.risk]+' | '+f.count+' |'),''].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
  const source=gateway?'gateway':'fixtures';
  const comparison=gateway?undefined:{
    baseline:'9f4da8ec',previousTransactions:525,previousSuccess:74,
    transactionDelta:rows.length-525,successDelta:matrix.filter(m=>m.success).length-74,
    addedRules:findings.map(f=>f.rule).filter(id=>!['10111','10024','10109','10015','10112'].includes(id)),
    removedRules:['10111','10024','10109','10015','10112'].filter(id=>!findings.some(f=>f.rule===id)),
  };
  writeFileSync(gateway?'security-results/gateway-zap.json':'security-results/zap.json',
    JSON.stringify({source,comparison,version:report['@version'],control,
    captured:rows.length,received:seen.size,covered:covered.size,total,findings,matrix,evidence},null,2));
  if (gateway) {
    return verify('passive',()=>{
      assert.ok(control && seen.size===rows.length && covered.size>0);
      assert.ok(findings.every(f=>f.risk===0),'Review staging alerts');
    });
  }
  await verify('zap/history',()=>{
    assert.ok(control,'Missing passive scanner control');
    assert.equal(seen.size,rows.length);
    assert.equal(covered.size,routes.size);
  });
  await verify('zap/success',()=>{
    assert.deepEqual(matrix.filter(m=>!m.success).map(m=>m.route),[]);
    const q=matrix.find(m=>m.route==='PUT /api/v1/posts/{postId}/verification-questions');
    for (const key of ['owner 200','non-owner 404','owner 409']) assert.ok(q.counts[key],key);
  });
  await verify('zap/services',()=>{
    assert.equal(python.size,7);
    for (const m of matrix.filter(m=>python.has(m.route) && m.route.includes(' POST '))) {
      const expected=m.service==='siglip'?'matching':'internal';
      assert.ok(m.counts[expected+' 200'] && m.counts['anonymous 401'] && m.counts['session 401'],m.route);
    }
  });
  await checkTraffic(rows);
  await verify('zap/header-regression',()=>{
    for (const f of findings) assert.ok(!['10055','10035','10021'].includes(String(f.rule)),f.name);
  });
  await verify('zap/risk',()=>assert.ok(findings.every(f=>f.risk===0),'Review Low, Medium or High alerts'));
}
