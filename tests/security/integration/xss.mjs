import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { registerPublicShare } from '../../../apps/core/dist/modules/posts/public-share.js';
import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { verify } from '../results.mjs';

const require = createRequire(new URL('../../../apps/core/package.json',import.meta.url));
await verify('CWE-79/share',async ()=>{
  const app=require('fastify')();
  const title='Ví <b>đỏ</b> & "thẻ"';
  const label="Cổng <em>Đông</em> & O'Brien";
  registerSecurityHeaders(app);
  registerPublicShare(app);
  app.get('/api/v1/posts/example',async ()=>({
    postId:'example',type:'found',status:'open',visibility:'visible',title,
    publicLocationLabel:label,areaId:'library',occurredAt:'2026-10-01T00:00:00Z',photos:[],
  }));
  let browser;
  try {
    const origin=await app.listen({host:'127.0.0.1',port:0});
    browser=await chromium.launch({channel:'chrome',headless:true});
    console.log('CWE-79 Chrome',browser.version());
    const page=await browser.newPage({serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin
      ? route.continue() : route.abort());
    const response=await page.goto(origin+'/share/posts/example');
    assert.equal(response.status(),200);
    const directives=response.headers()['content-security-policy'].split(';').map(d=>d.trim());
    assert.ok(directives.includes("script-src 'self'"));
    assert.ok(directives.includes("default-src 'none'"));
    await page.locator('#post').waitFor({state:'visible',timeout:10000});
    for (const [selector,text] of [['#title',title],['#place',label+' · Thư viện']]) {
      const nodes=await page.locator(selector).evaluate(el=>
        Array.from(el.childNodes,n=>[n.nodeType,n.textContent]));
      assert.deepEqual(nodes,[[3,text]]);
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await app.close();
  }
});
