// Real HTTPS gateway + multipart object storage + background workers + CPU models.
// Creates only synthetic records; use the isolated document demo Compose project.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { sampleCampusGeo } from '../../../packages/post-rules/campus-geo.ts';

assert.equal(process.env.LF_DOCUMENT_HTTP_DISPOSABLE,'1','Use the dedicated local demo stack.');
const gateway=new URL(process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443');
assert.equal(gateway.protocol,'https:');
assert.ok(['127.0.0.1','localhost'].includes(gateway.hostname),'HTTP smoke is limited to a local disposable stack.');
const mailbox='http://127.0.0.1:8025';
const results=[];
async function check(name,action){await action();results.push(name);console.log('PASS '+name);}
async function request(path,status,input,token,method=input===undefined?'GET':'POST',extra={}){
  const response=await fetch(new URL('/api/v1/'+path,gateway),{method,
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(input===undefined?{}:{'Content-Type':'application/json'}),...extra},
    body:input===undefined?undefined:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
  assert.ok([status].flat().includes(response.status),`${method} ${path}: HTTP ${response.status}`);
  return response.status===204?null:response.json();
}
async function poll(load,ready,label){
  for(let i=0;i<90;i++){const value=await load();if(ready(value))return value;await delay(1000);}
  throw new Error('Timed out: '+label);
}
async function account(){
  const email='document-http-'+randomUUID()+'@example.test',password='Synthetic!'+randomUUID();
  await request('accounts',202,{email,password});
  const list=await poll(async()=>{
    const r=await fetch(mailbox+'/api/v1/messages?limit=100',{signal:AbortSignal.timeout(5000)});return r.json();
  },value=>value.messages.some(m=>m.To.some(t=>t.Address===email)),'verification email');
  const message=list.messages.find(m=>m.To.some(t=>t.Address===email));
  const content=await (await fetch(mailbox+'/api/v1/message/'+message.ID)).json();
  const verification=content.Text.match(/#token=([a-zA-Z0-9_-]{43})/)?.[1];assert.ok(verification);
  await request('email-verifications',204,{token:verification});
  return (await request('auth/sessions',200,{email,password})).accessToken;
}
const require=createRequire(new URL('../../../apps/core/package.json',import.meta.url)),sharp=require('sharp');
const image=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="650">
<rect width="1100" height="650" fill="white"/><rect x="25" y="25" width="1050" height="600" rx="15" fill="white" stroke="black" stroke-width="5"/>
<g font-family="Arial" font-size="32" fill="black"><text x="80" y="105">STUDENT CARD - SYNTHETIC TEST</text>
<text x="80" y="185">HO TEN: NGUYEN VAN AN</text><text x="80" y="260">LOP: IT2</text><text x="80" y="335">MSSV: 22010001</text>
<text x="80" y="410">NGAY SINH: 02/03/2004</text><text x="80" y="485">DIA CHI: 123 DUONG ABC, QUAN XYZ</text></g></svg>`)).png().toBuffer();
let finder,loser,found,upload,review,published,lostPost;
const point={latitude:sampleCampusGeo.camera.latitude,longitude:sampleCampusGeo.camera.longitude};
const description='Bài thử nghiệm với dữ liệu giấy tờ hoàn toàn tổng hợp.';
await check('real account registration, email delivery, verification and sessions',async()=>{
  finder=await account();loser=await account();
});
await check('draft creation and multipart upload through the HTTPS media edge',async()=>{
  found=await request('post-drafts',201,{type:'found',title:'Nhặt thẻ sinh viên thử nghiệm',description,categoryId:'student_card',
    occurredAt:new Date().toISOString(),custody:'heldByFinder',location:{kind:'point',point}},finder);
  const grant=await request(`post-drafts/${found.draftId}/uploads`,201,{contentType:'image/png',sizeBytes:image.length,
    sha256:createHash('sha256').update(image).digest('hex')},finder,'POST',{'Idempotency-Key':randomUUID()});
  upload=grant.uploadId;
  const destination=new URL(grant.uploadUrl);assert.ok(['127.0.0.1','localhost'].includes(destination.hostname));
  const form=new FormData();for(const [key,value]of Object.entries(grant.formFields))form.append(key,value);
  form.append('file',new Blob([image],{type:'image/png'}),'synthetic.png');
  const response=await fetch(destination,{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.ok(response.ok,'Object storage refused multipart upload: '+response.status);
  const version=response.headers.get('x-amz-version-id');
  await request(`uploads/${upload}/confirmations`,[200,202],version?{objectVersion:version}:{},finder);
  await request(`post-drafts/${found.draftId}`,200,{photoUploadIds:[upload]},finder,'PATCH');
});
await check('background CPU OCR creates a private masked preview with real storage',async()=>{
  await request(`uploads/${upload}/redaction-jobs`,202,{},finder);
  const state=await poll(()=>request(`uploads/${upload}`,200,undefined,finder),value=>{
    const status=value.documentProcessing?.status;
    assert.ok(!['blocked','failed'].includes(status),'OCR job ended as '+status);
    return value.status==='ready'&&status==='needsReview';
  },'OCR and normalization');
  assert.ok(!JSON.stringify(state).includes('22010001'));
  const preview=await fetch(state.documentProcessing.previewUrl,{signal:AbortSignal.timeout(10000)});
  assert.equal(preview.status,200);
  assert.equal(preview.headers.get('content-type')?.split(';')[0],'image/webp');
  const masked=Buffer.from(await preview.arrayBuffer());
  assert.ok(masked.length>100);
  await mkdir('.local/document-integration',{recursive:true});
  await writeFile('.local/document-integration/http-masked-synthetic.webp',masked);
  await request(`uploads/${upload}/redaction-approvals`,200,{jobId:state.documentProcessing.jobId},finder);
});
await check('publication serves the exact approved masked image over public HTTPS',async()=>{
  await request(`post-drafts/${found.draftId}/verification-questions`,200,{questions:['Bạn có thể cho biết thông tin riêng để xác minh?']},finder,'PUT');
  const current=await request(`post-drafts/${found.draftId}`,200,undefined,finder);
  review=await request(`post-drafts/${found.draftId}/text-redaction-reviews`,201,{title:current.title,description:current.description},finder);
  published=await request(`post-drafts/${found.draftId}/publications`,201,{textReviewId:review.reviewId},finder);
  const imageResponse=await fetch(published.photos[0].url,{signal:AbortSignal.timeout(10000)});assert.equal(imageResponse.status,200);
  const publicBytes=Buffer.from(await imageResponse.arrayBuffer());
  const {readFile}=await import('node:fs/promises');
  assert.ok(publicBytes.equals(await readFile('.local/document-integration/http-masked-synthetic.webp')));
});
await check('text-only Lost receives a suggestion and another account cannot read it',async()=>{
  const draft=await request('post-drafts',201,{type:'lost',title:'Mất thẻ sinh viên thử nghiệm',description,categoryId:'student_card',
    documentDetails:{holderName:'Nguyễn Văn An',classCode:'IT2'},occurredAt:new Date().toISOString(),location:{kind:'circle',center:point,radiusM:30}},loser);
  lostPost=await request(`post-drafts/${draft.draftId}/publications`,201,{},loser);
  const matches=await poll(()=>request(`me/posts/${lostPost.postId}/match-suggestions`,200,undefined,loser),
    value=>{assert.notEqual(value.state,'failed');return value.items.some(m=>m.postId===published.postId);},'document matching');
  assert.ok(!JSON.stringify(matches).includes('22010001'));
  await request(`me/posts/${lostPost.postId}/match-suggestions`,404,undefined,finder);
  await request(`uploads/${upload}`,404,undefined,loser);
});
await writeFile('.local/document-integration/http-result.json',JSON.stringify({passed:results.length,checks:results,
  environment:'Live HTTPS Nginx, Core, PostgreSQL, S3-compatible storage, actual document/matching workers and CPU OCR/RapidFuzz Docker services',
  androidDeviceTested:false},null,2));
