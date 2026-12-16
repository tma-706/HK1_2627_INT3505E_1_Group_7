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
      if (url.endsWith('/photos/sample')) {
        return new Response('fixture',{headers:{'content-type':'image/webp'}});
      }
      return Response.json({postId:'example',type:'found',status:'open',visibility:'visible',
        title:'Public title',areaId:'library',occurredAt:'2026-10-01T00:00:00Z',photos:[{imageId:'sample',url:'https://core.test/api/v1/posts/example/photos/sample'}],
        privateNote:'PRIVATE_MARKER',documentDetails:{holderName:'PRIVATE_MARKER'}});
    };
    await import('../../../apps/core/dist/modules/posts/public-share-browser.js?fixture='+id);
    await setImmediate();
    if (id==='share-empty') {
      assert.equal(calls.length,0);
      assert.equal(elements.get('#status').textContent,'Liên kết không hợp lệ.');
      assert.equal(elements.get('#post').hidden,true);
    } else {
      const expected = ['/api/v1/posts/example','/api/v1/posts/example/photos/sample'];
      assert.deepEqual(calls,expected.map(url=>({url,credentials:'omit',cache:'no-store'})));
      assert.equal(elements.get('#place').textContent,'Thư viện · VNU Xuân Thủy');
      assert.equal(elements.get('#occurred').dateTime,'2026-10-01T00:00:00Z');
      const photo=elements.get('#photo');
      assert.equal(photo.hidden,false);
      assert.match(photo.src,/^blob:/);
      URL.revokeObjectURL(photo.src);
      assert.equal(elements.get('#post').hidden,false);
      assert.equal(elements.get('#title').textContent,'Public title');
      assert.ok(!JSON.stringify([...elements.values()]).includes('PRIVATE_MARKER'));
    }
  });
}
