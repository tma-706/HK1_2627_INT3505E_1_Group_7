import { gatewayRows } from './staging.mjs';
import { inspect } from './inspect.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { STATUS_CODES as statusCodes } from 'node:http';
import { spawnSync } from 'node:child_process';

const dir=process.env.LF_ZAP_DIR;
const origin='https://core.test';
const sentinelPath='/api/_security_tool_selfcheck';
const image='ghcr.io/zaproxy/zaproxy@sha256:9624669db72f54d86c4b46a7064518bd9bf79d8c61a4c31befa9923489f328af';
const harHeaders = (headers) => Object.entries(headers).flatMap(([name, value]) =>
  (Array.isArray(value) ? value : [value]).map((entry) => ({ name, value: String(entry) })),
);
export const sentinelRule = '10010';

function harEntry(url, method, headers, body, status, responseHeaders, responseBody, startedDateTime, time) {
  const target = new URL(url);
  const httpVersion = 'HTTP/1.1';
  return {
    startedDateTime, time,
    request: {
      method, url, httpVersion, cookies: [], headers: harHeaders(headers),
      queryString: Array.from(target.searchParams, ([name, value]) => ({ name, value })),
      headersSize: -1, bodySize: Buffer.byteLength(body),
      ...(body && { postData: { mimeType: 'application/json', text: body } }),
    },
    response: {
      status, statusText: statusCodes[status] ?? '', httpVersion, cookies: [], headers: harHeaders(responseHeaders),
      redirectURL: '', headersSize: -1, bodySize: Buffer.byteLength(responseBody),
      content: { size: Buffer.byteLength(responseBody), mimeType: responseHeaders['content-type'] ?? 'text/plain', text: responseBody },
    },
    cache: {}, timings: { send: 0, wait: time, receive: 0 },
  };
}


export function makeHar(exchanges, origin) {
  const sentinel = harEntry(origin + sentinelPath, 'GET', {}, '', 200, {
    'content-type': 'text/plain',
    'set-cookie': 'security_tool_selfcheck=synthetic; Secure; SameSite=Strict',
  }, 'synthetic passive-scanner control', new Date().toISOString(), 0);
  return { log: { version: '1.2', creator: { name: 'Lost & Found fixture', version: '1' },
    entries: [...exchanges.map(({ har }) => har), sentinel] } };
}
const read=name=>readFileSync(dir+'/'+name,'utf8');
const gateway=process.argv.includes('--gateway');
const rows=gateway
  ? gatewayRows(JSON.parse(readFileSync(process.env.LF_STAGING_HAR,'utf8')),process.env.LF_STAGING_ORIGIN)
  : read('traffic.jsonl').trim().split('\n').map(JSON.parse);
const exchanges=rows.map((r,i)=>{
  const har=harEntry(origin+r.url,r.method,{...r.headers,'x-fixture-id':String(i)},r.body,
    r.status,r.response,r.text,new Date().toISOString(),0);
  if (r.binary) {
    har.response.content.encoding='base64';
    har.response.bodySize=har.response.content.size=Buffer.from(r.text,'base64').length;
  }
  return {har};
});
writeFileSync(dir+'/input.har',JSON.stringify(makeHar(exchanges,origin)),{mode:0o600});
copyFileSync('tests/security/zap/plan.yaml',dir+'/plan.yaml');
const result=spawnSync('docker',['run','--rm','--network','none','--hostname','localhost',
  '--user',process.getuid()+':'+process.getgid(),'-e','HOME=/zap/wrk','-v',dir+':/zap/wrk',
  image,'zap.sh','-dir','/zap/wrk/home','-cmd','-autorun','/zap/wrk/plan.yaml'],
  {timeout:420000,encoding:'utf8',maxBuffer:16000000});
writeFileSync(dir+'/scan.log',result.stdout+result.stderr);
console.log('ZAP exit',result.status);
assert.equal(result.status,0,'ZAP automation failed');
for (const job of ['import','passiveScan-wait','export','report','exitStatus']) {
  assert.ok(result.stdout.includes('Job '+job+' finished'),job);
}
await inspect(dir,rows,gateway);
