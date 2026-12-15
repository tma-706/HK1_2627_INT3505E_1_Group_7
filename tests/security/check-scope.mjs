import assert from 'node:assert/strict';
import { operations, yaml, read } from './contract.mjs';
import { record } from './results.mjs';

export const criteria = yaml('criteria');
export const surfaces = yaml('surfaces');
export const cases = new Map();
const sec = n => 'SEC-' + String(n).padStart(2,'0');
function add(caseId, n, surface, flow, expected, runner='integration') {
  assert(!cases.has(caseId), caseId);
  assert(['inventory','integration','unit','semgrep','planned','android','staging'].includes(runner),caseId);
  assert(criteria[sec(n)] && surfaces[surface]?.sec.includes(n) && expected && flow, caseId);
  cases.set(caseId,{caseId,criterion:sec(n),surface,flow,expected,runner,reason:surfaces[surface].reason});
}
// Supplemental report cases outside the ten API Top 10 categories.
for (const [caseId,criterion,surface,expected] of [
  ['CWE-89/search','CWE-89','listPublicPosts','Bind search terms and filters without changing the SQL statement'],
  ['CWE-79/share','CWE-79','core GET /share/posts/*','Render title and location exclusively as text nodes in Chrome'],
]) {
  assert.ok(surfaces[surface]);
  cases.set(caseId,{caseId,criterion,surface,flow:'posts',expected,runner:'integration'});
}
for (const [id,row] of Object.entries(yaml('cases'))) add(id,...row);
for (const [id,s] of Object.entries(surfaces)) {
  if (s.auth) {
    assert(s.sec.includes(9),id);
    add('inventory/'+id,9,id,'inventory','Match method and path with registered route','inventory');
  }
  if (s.auth === 'session') add('anonymous/'+id,2,id,'session','Require a session (401)');
  if (s.adapter && s.sec.includes(7) && !['google','s3'].includes(id)) {
    add('destination/'+id,7,id,'adapters','Use expected URL, reject redirects and set timeout');
    for (const mode of ['timeout','status','schema']) {
      if (mode === 'schema' && id === 'resend') continue;
      add(mode+'/'+id,10,id,'adapters','Reject fixture response: '+mode);
    }
  }
}
for (const [fixture,groups] of Object.entries(yaml('responses'))) {
  for (const [kind,ids] of Object.entries(groups)) for (const id of ids) {
    const flow = fixture === 'documents' ? 'media' : fixture === 'workflow'
      ? (/MyPost/.test(id) ? 'posts' : /Upload/.test(id) ? 'media' : 'handover')
      : id.includes('Reset') || id === 'resetPassword' ? 'reset' : 'registration';
    if (kind === 'fields') add('fields/'+id,3,id,flow,'Successful response matches the OpenAPI field schema');
    else if (kind === 'private') add('private/'+id,8,id,flow,'Successful response has Cache-Control no-store');
    else throw Error('Unknown response check '+kind);
  }
}
// Reserve a visible backlog entry for every scope pair without a named case.
for (const [id,s] of Object.entries(surfaces)) {
  for (const n of s.sec) {
    if (![...cases.values()].some(c=>c.surface===id && c.criterion===sec(n))) {
      const flow = /google|Email|Account|Session|Password|resend/i.test(id) ? (/reset/i.test(id) ? 'reset' : 'registration')
        : /Claim|Conversation|Message|Interaction|Return|Handover/.test(id) ? 'handover'
        : /Upload|media|Photo|Avatar|Redaction|ocr|supabase|s3/.test(id) ? 'media'
        : /Match|rapidfuzz|siglip|Notification/.test(id) ? 'matching'
        : /Post|Draft|Search|Categories/.test(id) ? 'posts' : 'deployment';
      add(sec(n)+'/'+id,n,id,flow,criteria[sec(n)].expected,'planned');
    }
  }
}
export const http = Object.values(surfaces).filter(s=>s.auth).length;
export function checkScope() {
  assert.deepEqual(Object.keys(criteria),Array.from({length:10},(_,i)=>sec(i+1)));
  const contract = Object.entries(surfaces).filter(([,s])=>s.route).map(([id,{route,auth}])=>({id,route,auth}));
  assert.deepEqual(operations.toSorted((a,b)=>a.id.localeCompare(b.id)),contract.toSorted((a,b)=>a.id.localeCompare(b.id)));
  const inventory = read('docs/api/current-api-inventory.md');
  const services = {Redaction:'ocr','Matching giấy tờ (RapidFuzz)':'rapidfuzz','Matching đồ vật (SigLIP 2)':'siglip'};
  const documented = [];
  for (const row of inventory.split('## Tích hợp ngoài')[0].split('\n')) {
    const [,service,route] = row.match(/^\| (?:([^|`]+) \| )?`((?:GET|POST|PATCH|PUT|DELETE) \/[^`]+)` \|/) ?? [];
    if (route) documented.push((service ? services[service] : 'core')+' '+route);
  }
  const declared = Object.entries(surfaces).filter(([,s])=>s.auth).map(([id,s])=>s.route?'core '+s.route:id);
  assert.deepEqual(documented.sort(),declared.sort());
  const internal = [];
  for (const [service,file] of [['ocr','apps/redaction-service/redaction_service/api.py'],
    ['rapidfuzz','apps/matching-service/matching_service/api.py']]) {
    for (const [,method,path] of read(file).matchAll(/@app\.(\w+)\(["'](\/[^"']*)["']/g)) {
      internal.push(service+' '+method.toUpperCase()+' '+path);
    }
  }
  let method;
  for (const line of read('notebooks/siglip2_matching_service.py').split('\n')) {
    method = line.match(/def do_(\w+)/)?.[1] ?? method;
    const path = line.match(/self\.path [!=]= "([^"]+)"/)?.[1];
    if (path) internal.push('siglip '+method+' '+path);
  }
  assert.deepEqual(internal.sort(),Object.keys(surfaces).filter(id=>/^(ocr|rapidfuzz|siglip) /.test(id)).sort());
  assert.equal(http,83);
  for (const id of internal) record('inventory/'+id);
  console.log(contract.length,'Core v1 operations,',http,'HTTP routes,',cases.size,'cases');
}
if (import.meta.main) checkScope();
