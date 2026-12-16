import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createSupabaseMediaStorage } from '../../../apps/core/dist/modules/media/supabase-storage.js';
import { verify } from '../results.mjs';

const config={projectUrl:'https://storage.test',origin:'https://gateway.test',bucket:'private',
  key:'sb_secret_'+randomUUID(),grantSecret:randomUUID(),uploadSeconds:300};
const storage=createSupabaseMediaStorage(config);
const data=Buffer.from('sample');
const image={object_key:'uploads/posts/sample',content_type:'image/png',size_bytes:data.length,
  sha256:createHash('sha256').update(data).digest('hex')};
const key='renditions/posts/sample/result.webp';
const future=new Date(Date.now()+120_000);
const past=new Date(0);
const signed=await storage.upload(image,future);
const grant=storage.openUpload(signed.fields.grant);
const bytes=(body=data,type=image.content_type)=>new Response(body,{headers:{'content-type':type}});
const status=code=>new Response(null,{status:code});
const calls=[];
let replies=[];
globalThis.fetch=async (url,init)=>{
  assert.equal(init.redirect,'error');
  assert.equal(init.headers.get('apikey'),config.key);
  assert.equal(init.headers.has('authorization'),false);
  assert.equal(new URL(url).origin,config.projectUrl);
  calls.push([init.method??'GET',new URL(url).pathname,init.body]);
  assert.ok(replies.length,'unexpected storage request');
  return replies.shift();
};
async function withReplies(responses,action) {
  calls.length=0;
  replies=responses;
  await action();
  assert.equal(replies.length,0);
}

await verify('storage-origins',()=>{
  for (const field of ['origin','projectUrl']) {
    for (const value of ['invalid','http://fixture.test','https://fixture.test/path']) {
      assert.throws(()=>createSupabaseMediaStorage({...config,[field]:value}),/HTTPS origin/);
    }
  }
  assert.throws(()=>createSupabaseMediaStorage({...config,bucket:'a/b'}),/BUCKET/);
  assert.throws(()=>createSupabaseMediaStorage({...config,grantSecret:'x'.repeat(31)}),/32 bytes/);
});
await verify('storage-declarations',async ()=>{
  for (const size_bytes of [0,1.5,10_000_001]) {
    await assert.rejects(storage.upload({...image,size_bytes},future),/Invalid media upload/);
  }
  for (const size_bytes of [1,10_000_000]) {
    const result=await storage.upload({...image,size_bytes},future);
    assert.equal(storage.openUpload(result.fields.grant).size_bytes,size_bytes);
  }
});
await verify('storage-grant-scope',async ()=>{
  const token=new URL(await storage.signPostPreview(key,'image/webp',future)).searchParams.get('token');
  assert.equal(storage.openUpload(token),null);
  assert.equal(await storage.readPreview(signed.fields.grant),null);
  assert.equal(await storage.upload(image,past),null);
  assert.equal(await storage.signPostPreview(key,'image/webp',past),null);
  assert.equal(await storage.signPostPreview(image.object_key,'image/webp',future),null);
  assert.equal(await storage.signPostPreview(key,'image/png',future),null);
  assert.equal(await storage.storeUpload({...grant,expires:0},data,image.sha256),null);
  assert.equal(await storage.storeUpload(grant,data,'wrong'),null);
  assert.equal(calls.length,0);
});
const store=()=>storage.storeUpload(grant,data,image.sha256);
await verify('storage-conflicts',async ()=>{
  let version;
  await withReplies([status(201)],async ()=>{ version=await store(); });
  assert.match(version,/^sha256-[a-f0-9]{64}$/);
  for (const error of [{statusCode:'409'},{code:'KeyAlreadyExists'},{error:'Duplicate'},{message:'Asset already exists'}]) {
    await withReplies([Response.json(error,{status:400}),bytes()],async ()=>{
      assert.equal(await store(),version);
      assert.deepEqual(calls.map(c=>c[0]),['POST','GET']);
    });
  }
  await withReplies([Response.json({code:'already_exists'},{status:409}),bytes('change')],async ()=>{
    await assert.rejects(store(),/expected bytes/);
  });
  await withReplies([status(400)],async ()=>assert.rejects(store(),/storage write failed/));
  await withReplies([],async ()=>{
    assert.equal(await storage.confirmVersion(image,'stale'),null);
    assert.equal(await storage.readSource(image,'stale'),null);
  });
  await withReplies([bytes()],async ()=>assert.equal(await storage.confirmVersion(image,version),version));
});
await verify('storage-source',async ()=>{
  for (const response of [status(404),status(204),bytes('short'),bytes('oversize'),bytes('change'),
    bytes(data,'image/jpeg'),...[{statusCode:404},{error:'not_found'},{code:'NoSuchKey'}].map(e=>Response.json(e,{status:400}))]) {
    await withReplies([response],async ()=>assert.equal(await storage.preview(image,future),null));
  }
  for (const code of [400,503]) {
    await withReplies([status(code)],async ()=>assert.rejects(storage.preview(image,future),/storage read failed/));
  }
  await withReplies([bytes(),bytes()],async ()=>{
    const url=new URL(await storage.preview(image,future));
    assert.equal(url.origin,config.origin);
    assert.deepEqual(await storage.readPreview(url.searchParams.get('token')),{bytes:data,type:image.content_type});
  });
});
await verify('storage-rendition',async ()=>{
  const duplicate=()=>Response.json({error:'Duplicate'},{status:409});
  await withReplies([duplicate(),bytes(data,'image/webp')],()=>storage.writeAvatar(key,data));
  await withReplies([duplicate(),bytes('change','image/webp')],async ()=>{
    await assert.rejects(storage.writeAvatar(key,data),/rendition write failed/);
  });
  await withReplies([bytes(Buffer.alloc(2_000_001),'image/webp')],async ()=>assert.equal(await storage.readAvatar(key),null));
});
await verify('storage-cleanup',async ()=>{
  const prefix='renditions/posts/sample/';
  const entry={name:'result.webp',id:'fixture'};
  const remove=()=>storage.removeVersions(prefix,false);
  for (const invalid of [{...entry,id:null},{...entry,name:'nested/item'},{...entry,name:''}]) {
    await withReplies([Response.json([entry,invalid])],async ()=>assert.rejects(remove(),/Unexpected entry/));
    assert.equal(calls.length,1);
  }
  await withReplies([Response.json([entry]),status(200),Response.json([])],remove);
  assert.deepEqual(calls.map(c=>c[0]),['POST','DELETE','POST']);
  assert.equal(JSON.parse(calls[0][2]).prefix,prefix);
  assert.deepEqual(JSON.parse(calls[1][2]),{prefixes:[key]});
  await withReplies([status(404)],()=>storage.removeVersions(image.object_key,true));
  assert.deepEqual(JSON.parse(calls[0][2]),{prefixes:[image.object_key]});
  await withReplies([Response.json([entry]),status(200),Response.json([entry])],
    async ()=>assert.rejects(remove(),/did not complete/));
  await withReplies([status(503)],async ()=>assert.rejects(remove(),/list failed/));
  await withReplies([Response.json([entry]),status(503)],async ()=>assert.rejects(remove(),/removal failed/));
});
await verify('storage-expiry',async ()=>{
  const now=Date.now;
  let clock=now();
  Date.now=()=>clock;
  try {
    const expires=new Date(clock+5000);
    const upload=await storage.upload(image,expires);
    const preview=new URL(await storage.signPostPreview(key,'image/webp',expires)).searchParams.get('token');
    clock=+expires-1;
    assert.ok(storage.openUpload(upload.fields.grant));
    await withReplies([bytes(data,'image/webp')],async ()=>{
      assert.deepEqual((await storage.readPreview(preview)).bytes,data);
    });
    clock++;
    await withReplies([],async ()=>{
      assert.equal(storage.openUpload(upload.fields.grant),null);
      assert.equal(await storage.readPreview(preview),null);
    });
  } finally { Date.now=now; }
});
