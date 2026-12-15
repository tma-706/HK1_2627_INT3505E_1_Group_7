import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { capture } from '../zap/capture.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { registerPublicAvatars } from '../../../apps/core/dist/modules/profile/media.js';
import { registerSupabaseMedia } from '../../../apps/core/dist/modules/media/supabase-routes.js';
import { createSupabaseMediaStorage } from '../../../apps/core/dist/modules/media/supabase-storage.js';
import { verify } from '../results.mjs';

const require = createRequire(new URL('../../../apps/core/package.json',import.meta.url));
const app = require('fastify')();
registerSecurityHeaders(app);
capture(app,'media');
const storage = createSupabaseMediaStorage({projectUrl:'https://storage.test', origin:'https://core.test',
  grantSecret:randomUUID(), key:randomUUID(), bucket:'originals', uploadSeconds:300});
const avatarId = randomUUID();
const webp = Buffer.from('524946461a000000574542505650384c0d0000002f000000000710fd8ffe070000','hex');
const avatarKey = 'renditions/avatar/sample.webp';
const objects = new Map([[avatarKey,webp]]);
const requests = [];
globalThis.fetch = async (url,init) => {
  const prefix = 'https://storage.test/storage/v1/object/' + (init.method==='POST'?'':'authenticated/') + 'originals/';
  assert.ok(url.startsWith(prefix));
  const key = url.slice(prefix.length);
  requests.push(key);
  if (init.method==='POST') {
    objects.set(key,Buffer.from(await new Response(init.body).arrayBuffer()));
    return new Response(null,{status:201});
  }
  return objects.has(key) ? new Response(objects.get(key),{headers:{'content-type':'image/webp'}})
    : new Response(null,{status:404});
};
let attached = true;
const db = {query:async (_sql,[id])=>({rows:attached && id===avatarId?[{rendition_key:avatarKey}]:[]})};
registerPublicAvatars(app,db,storage);
app.register(scope=>registerSupabaseMedia(scope,storage));
try {
  await verify('avatar-fields',async ()=>{
    const url = '/api/v1/avatars/'+avatarId;
    const response = await app.inject(url);
    assert.equal(response.statusCode,200);
    assert.deepEqual(response.rawPayload,webp);
    assert.equal(response.headers['content-type'],'image/webp');
    attached=false;
    assert.equal((await app.inject(url)).statusCode,404);
    assert.deepEqual(requests,[avatarKey]);
  });
  await verify('avatar-headers',async ()=>{
    for (const state of [true,false]) {
      attached=state;
      const response=await app.inject('/api/v1/avatars/'+avatarId);
      assert.equal(response.headers['cache-control'],'no-store');
      assert.equal(response.headers['x-content-type-options'],'nosniff');
    }
  });
  const until=new Date(Date.now()+60_000);
  const sample=Buffer.from('fixture-a');
  const key='uploads/posts/sample';
  const signed=await storage.upload({object_key:key,content_type:'image/png',size_bytes:sample.length,
    sha256:createHash('sha256').update(sample).digest('hex')},until);
  async function upload(bytes) {
    const form=new FormData();
    form.set('grant',signed.fields.grant);
    form.set('file',new Blob([bytes],{type:'image/png'}),'sample.png');
    const request=new Request(signed.url,{method:'POST',body:form});
    return app.inject({method:'POST',url:'/_media/upload',headers:{'content-type':request.headers.get('content-type')},
      payload:Buffer.from(await request.arrayBuffer())});
  }
  await verify('upload-binding',async ()=>{
    requests.length=0;
    assert.equal((await upload(Buffer.from('fixture-b'))).statusCode,422);
    assert.equal(requests.length,0);
    assert.equal((await upload(sample)).statusCode,204);
    assert.deepEqual(requests,[key]);
    assert.deepEqual(objects.get(key),sample);
  });
  await verify('upload-headers',async ()=>{
    const rejected=await upload(Buffer.from('fixture-b'));
    assert.equal(rejected.statusCode,422);
    assert.equal(rejected.headers['cache-control'],'private, no-store');
    assert.equal(rejected.headers['x-content-type-options'],'nosniff');
    assert.deepEqual(Object.keys(rejected.json()).sort(),['code','status','title','type']);
  });
  await verify('preview-binding',async ()=>{
    requests.length=0;
    for (const name of ['one','two']) {
      const path='renditions/posts/'+name+'.webp';
      const bytes=Buffer.from(name);
      objects.set(path,bytes);
      const url=new URL(await storage.signPostPreview(path,'image/webp',until));
      const result=await app.inject(url.pathname+url.search);
      assert.equal(result.statusCode,200);
      assert.deepEqual(result.rawPayload,bytes);
      assert.equal(result.headers['cache-control'],'private, no-store');
    }
    assert.deepEqual(requests,['renditions/posts/one.webp','renditions/posts/two.webp']);
  });
} finally {
  await app.close();
}
