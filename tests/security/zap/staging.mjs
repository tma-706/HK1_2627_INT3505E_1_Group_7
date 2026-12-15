import assert from 'node:assert/strict';
import { yaml } from '../contract.mjs';

// Import a pre-sanitized release archive only. Never replay a request or retain raw URLs.
export function gatewayRows(har, expectedOrigin) {
  const origin=new URL(expectedOrigin);
  assert.ok(origin.protocol==='https:' && origin.href===origin.origin+'/','Invalid staging origin');
  const known=Object.entries(yaml('surfaces')).flatMap(([id,s])=>{
    if (!s.route && !id.startsWith('core ')) return [];
    const [method,path]=(s.route??id.slice(5)).split(' ');
    return [{method,path,parts:path.split('/')}];
  });
  const rows=[];
  for (const {request,response} of har.log.entries) {
    const url=new URL(request.url);
    if (url.origin!==origin.origin) continue;
    const parts=url.pathname.split('/');
    const route=known.find(r=>r.method===request.method && r.parts.length===parts.length &&
      r.parts.every((p,i)=>p===parts[i] || ((p.startsWith('{') || p==='*') && parts[i])));
    if (!route) continue;
    assert.ok(!url.username && !url.password && !request.cookies?.length && !response.cookies?.length);
    assert.ok(![...request.headers,...response.headers].some(h=>/^(authorization|cookie|set-cookie|proxy-authorization)$/i.test(h.name)),
      'Remove credentials from staging archive');
    assert.ok(Number.isInteger(response.status) && response.status>=100 && response.status<600);
    const headers=Object.fromEntries(response.headers.map(h=>[h.name.toLowerCase(),h.value]));
    const body=response.content??{};
    const path=route.path.replace(/\{\w+\}/g,'sample').replace('*','sample');
    const query=new URLSearchParams();
    for (const key of url.searchParams.keys()) query.set(key,'redacted');
    rows.push({fixture:'gateway',actor:'redacted',method:route.method,route:route.path,
      url:path+(query.size?'?'+query:''),headers:{host:'core.test'},body:'',
      status:response.status,response:headers,text:body.text??'',binary:body.encoding==='base64'});
  }
  assert.ok(rows.some(r=>r.status>=200 && r.status<300),'No successful staging transaction');
  return rows;
}
