import assert from 'node:assert/strict';
import { verify } from '../results.mjs';
import { configuredDocumentProcessor, configuredDocumentMatcher, documentMatcherVersion } from '../../../apps/core/dist/modules/documents/providers.js';
import { configuredSemanticMatcher } from '../../../apps/core/dist/modules/matching/siglip.js';
import { createSupabaseMediaStorage } from '../../../apps/core/dist/modules/media/supabase-storage.js';
import { resendDelivery } from '../../../apps/core/dist/modules/identity/email-jobs.js';

const secret = 'x'.repeat(40);
Object.assign(process.env, {
  LF_DOCUMENT_SERVICE_URL:'https://ocr.test', LF_MATCHING_SERVICE_URL:'https://matching.test',
  LF_MATCHING_ORIGIN:'https://semantic.test', LF_MATCHING_TOKEN:secret, LF_INTERNAL_SERVICE_TOKEN:secret,
});
const storage = createSupabaseMediaStorage({projectUrl:'https://storage.test', origin:'https://core.test',
  grantSecret:secret, key:secret, bucket:'originals', uploadSeconds:300});
const matcher = configuredDocumentMatcher();
const adapters = {
  ocr:['https://ocr.test/v1/analyses', () => configuredDocumentProcessor().analyse(Buffer.from('fixture'))],
  rapidfuzz:['https://matching.test/v1/profiles', () => matcher.profiles({documents:[]})],
  siglip:['https://semantic.test/rank', () => configuredSemanticMatcher().rank({},[])],
  supabase:['https://storage.test/storage/v1/bucket/originals', () => storage.ready()],
  resend:['https://api.resend.com/emails', () => resendDelivery(secret,'from@example.test')({
    email:'to@example.test', subject:'Fixture', text:'Fixture', idempotencyKey:'fixture',
  })],
};
// Associate the exact timeout with the signal passed to fetch, without sleeping.
const budgets = {ocr:80_000,rapidfuzz:80_000,siglip:50_000,supabase:1500,resend:5000};
const documentErrors = {
  status:{name:'InternalDocumentServiceError',code:'SERVICE_HTTP_ERROR',status:503},
  schema:{name:'InternalDocumentServiceError',code:'SERVICE_CONTRACT_ERROR'},
  timeout:{name:'InternalDocumentServiceError',code:'SERVICE_TIMEOUT'},
};
const errors = {
  ocr: documentErrors,
  rapidfuzz: documentErrors,
  siglip: {status:/Matching service request failed/,schema:/Invalid matching service response/},
  supabase: {status:/Supabase media bucket is unavailable/,schema:/bucket must be private/},
  resend: {status:/Identity email could not be delivered/},
};
const deadlines = new WeakMap();
const realTimeout = AbortSignal.timeout;
AbortSignal.timeout = ms => {
  const signal = realTimeout.call(AbortSignal,ms);
  deadlines.set(signal,ms);
  return signal;
};
let reply;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({url:String(url), redirect:init.redirect, timeout:deadlines.get(init.signal)});
  return reply();
};
for (const [name,[url,call]] of Object.entries(adapters)) {
  for (const mode of ['status','timeout',...(name === 'resend' ? [] : ['schema'])]) {
    await verify(mode + '/' + name, async () => {
      calls.length = 0;
      reply = () => {
        if (mode === 'timeout') throw new DOMException('fixture','TimeoutError');
        return mode === 'status' ? new Response(null,{status:503}) : Response.json({});
      };
      await assert.rejects(call(),errors[name][mode] ?? {name:'TimeoutError'});
      if (mode==='timeout') assert.equal(calls[0]?.timeout,budgets[name]);
      assert.equal(calls.length,1);
    });
    if (mode === 'status') await verify('destination/' + name, () => {
      assert.deepEqual(calls,[{url,redirect:'error',timeout:budgets[name]}]);
    });
  }
}
AbortSignal.timeout = realTimeout;
await verify('success/siglip',async ()=>{
  const items = [{candidatePostId:'sample',score:0.91}];
  reply = () => Response.json({items});
  const post = {description:'Wallet',title:'Wallet',latitude:null,longitude:null,radiusM:null,
    occurredAt:new Date('2026-01-01T00:00:00Z'),occurredUntil:null};
  assert.deepEqual(await configuredSemanticMatcher().rank(post,[{...post,postId:'sample'}]),items);
});
await verify('success/ocr',async ()=>{
  const analysis = {policyVersion:'document-redaction-v2',redactedImageBase64:'',
    metadata:{documents:[],review_reasons:[],blocking_reasons:['fixture'],publication_status:'blocked'}};
  reply = () => Response.json(analysis);
  assert.deepEqual(await adapters.ocr[1](),analysis);
});
await verify('success/resend',async ()=>{
  reply = () => Response.json({id:'delivery'});
  await adapters.resend[1]();
});
await verify('bucket-policy', async () => {
  reply = () => Response.json({public:false});
  await storage.ready();
  reply = () => Response.json({public:true});
  await assert.rejects(storage.ready(), /must be private/);
});
await verify('regions', async () => {
  calls.length = 0;
  reply = () => Response.json({matcherVersion:documentMatcherVersion,state:'insufficientData',profiles:[]});
  const input = {documents:Array.from({length:150},(_,i)=>({id:String(i),full_text:'fixture'}))};
  await matcher.profiles(input);
  input.documents.push({id:'last',full_text:'fixture'});
  await assert.rejects(matcher.profiles(input), /Too many document regions/);
  assert.equal(calls.length,1);
});

const image = {object_key:'uploads/posts/fixture',content_type:'image/png',size_bytes:10_000_000,sha256:'a'.repeat(64)};
const until = new Date(Date.now()+120_000);
const upload = await storage.upload(image,until);
await verify('grant-size',async () => {
  assert.equal(storage.openUpload(upload.fields.grant).size_bytes,10_000_000);
  await assert.rejects(storage.upload({...image,size_bytes:10_000_001},until),/Invalid media upload/);
});
const preview = await storage.signPostPreview('renditions/posts/sample.webp','image/webp',until);
const token = new URL(preview).searchParams.get('token');
await verify('grant-purpose',() => {
  assert.equal(storage.openUpload(token),null);
  assert.equal(storage.openUpload(upload.fields.grant).object_key,image.object_key);
});
await verify('preview-purpose',async () => {
  calls.length = 0;
  assert.equal(await storage.readPreview(upload.fields.grant),null);
  assert.equal(calls.length,0);
});
await verify('preview-image',async () => {
  const bytes = Buffer.from('524946461a000000574542505650384c0d0000002f000000000710fd8ffe070000','hex');
  reply = () => new Response(bytes,{headers:{'Content-Type':'image/webp'}});
  assert.deepEqual(await storage.readPreview(token),{bytes,type:'image/webp'});
  assert.equal(calls.at(-1).url,'https://storage.test/storage/v1/object/authenticated/originals/renditions/posts/sample.webp');
  reply = () => new Response(bytes,{headers:{'Content-Type':'image/png'}});
  assert.equal(await storage.readPreview(token),null);
});
