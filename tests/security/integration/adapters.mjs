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
let reply;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({url:String(url), redirect:init.redirect, timeout:init.signal instanceof AbortSignal});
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
      await assert.rejects(call());
      assert.equal(calls.length,1);
    });
    if (mode === 'status') await verify('destination/' + name, () => {
      assert.deepEqual(calls,[{url,redirect:'error',timeout:true}]);
    });
  }
}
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
