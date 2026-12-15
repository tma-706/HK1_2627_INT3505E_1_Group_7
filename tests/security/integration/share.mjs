import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { verify } from '../results.mjs';

// Execute the built share client in an isolated Node process with a minimal DOM.
for (const [id,path] of [['share-empty','/share/posts'],['share-fields','/share/posts/example']]) {
  await verify(id,async ()=>{
    const elements = new Map();
    const calls = [];
    globalThis.window = {addEventListener(){}};
    globalThis.document = {querySelector(selector) {
      const element={addEventListener(){},removeAttribute(){}};
      elements.set(selector,element);
      return element;
    }};
    globalThis.location = new URL('https://core.test'+path);
    globalThis.fetch = async (url,init)=>{
      calls.push({url,credentials:init.credentials,cache:init.cache});
      return Response.json({postId:'example',type:'found',status:'open',visibility:'visible',
        title:'Public title',areaId:'library',occurredAt:'2026-10-01T00:00:00Z',photos:[],
        privateNote:'PRIVATE_MARKER',documentDetails:{holderName:'PRIVATE_MARKER'}});
    };
    await import('../../../apps/core/dist/modules/posts/public-share-browser.js?fixture='+id);
    await setImmediate();
    if (id==='share-empty') {
      assert.equal(calls.length,0);
      assert.equal(elements.get('#post').hidden,true);
    } else {
      assert.deepEqual(calls,[{url:'/api/v1/posts/example',credentials:'omit',cache:'no-store'}]);
      assert.equal(elements.get('#post').hidden,false);
      assert.equal(elements.get('#title').textContent,'Public title');
      assert.ok(!JSON.stringify([...elements.values()]).includes('PRIVATE_MARKER'));
    }
  });
}
