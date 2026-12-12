// Disposable PostgreSQL + live Python services. Never point this at a shared database.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';
import { tokenDigest } from '../../../apps/core/dist/modules/identity/credentials.js';
import { registerPostDrafts } from '../../../apps/core/dist/modules/posts/drafts.js';
import { registerDraftUploads, draftPhotoHandlers } from '../../../apps/core/dist/modules/posts/draft-images.js';
import { registerDocumentRoutes } from '../../../apps/core/dist/modules/documents/routes.js';
import { registerMatchingRoutes } from '../../../apps/core/dist/modules/matching/routes.js';
import { createDocumentWorker } from '../../../apps/core/dist/modules/documents/worker.js';
import { createMatchingWorker } from '../../../apps/core/dist/modules/matching/worker.js';
import { configuredDocumentProcessor, configuredDocumentMatcher } from '../../../apps/core/dist/modules/documents/providers.js';
import { sampleCampusGeo } from '../../../packages/post-rules/campus-geo.ts';

assert.equal(process.env.LF_DOCUMENT_TEST_DISPOSABLE,'1','Set LF_DOCUMENT_TEST_DISPOSABLE=1 for the dedicated test database.');
const require = createRequire(new URL('../../../apps/core/package.json',import.meta.url));
const { Pool } = require('pg'), Fastify = require('fastify'), sharp = require('sharp');
const config = {host:'127.0.0.1',port:Number(process.env.LF_DOCUMENT_TEST_PGPORT),database:'campus'};
assert.ok(config.port > 0);
const admin = new Pool({...config,user:'campus_admin',password:process.env.LF_DOCUMENT_TEST_ADMIN_PASSWORD});
const core = new Pool({...config,user:'core_identity',password:'test-identity'});
const workerRole = process.env.LF_DOCUMENT_TEST_WORKER_ROLE ?? 'identity_worker';
assert.ok(['identity_worker','core_image_worker'].includes(workerRole));
const worker = new Pool({...config,user:workerRole,password:'test-worker'});
const identities = [], run = randomUUID();
const results = [];
async function check(name, action) { await action();results.push(name);console.log('PASS '+name); }
async function account() {
  const id = randomUUID(), token = randomBytes(32).toString('base64url');
  await admin.query(`INSERT INTO public.identity_accounts(account_id,email_normalized,password_hash,verified_at)
    VALUES ($1,$2,'synthetic-no-login',now())`,[id,`${id}@example.test`]);
  await admin.query(`INSERT INTO public.identity_sessions(token_digest,account_id,issued_at,expires_at)
    VALUES ($1,$2,now(),now()+interval '8 hours')`,[tokenDigest(token),id]);
  identities.push(id);return {id,token};
}
const bytes = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="650">
  <rect width="1100" height="650" fill="white"/><rect x="25" y="25" width="1050" height="600" rx="15" fill="white" stroke="black" stroke-width="5"/>
  <g font-family="Arial" font-size="32" fill="black">
    <text x="80" y="105">STUDENT CARD - SYNTHETIC TEST</text><text x="80" y="185">HO TEN: NGUYEN VAN AN</text>
    <text x="80" y="260">LOP: IT2</text><text x="80" y="335">MSSV: 22010001</text>
    <text x="80" y="410">NGAY SINH: 02/03/2004</text><text x="80" y="485">DIA CHI: 123 DUONG ABC, QUAN XYZ</text>
  </g></svg>`)).png().toBuffer();
const renditions = new Map();
const storage = { kind:'test',readSource:async()=>bytes, writeAvatar:async(key,value)=>renditions.set(key,value),
  signPostPreview:async key=>'https://preview.example.test/'+key, uploadEndpoint:'https://upload.example.test',
  upload:async()=>({fields:{},expiration:new Date(Date.now()+300000)}), confirmVersion:async()=> 'source-v1' };
const app = Fastify();
const identity=createIdentityService(core,randomBytes(32));
app.register(scope=>registerPostDrafts(scope,identity,'https://gateway.example.test',storage));
app.register(scope=>registerDraftUploads(scope,identity,storage));
app.register(scope=>registerDocumentRoutes(scope,identity,storage));
app.register(scope=>registerMatchingRoutes(scope,identity));
app.get('/api/v1/uploads/:uploadId',draftPhotoHandlers(identity,storage).status);
async function request(owner,method,path,body,status=200) {
  const response=await app.inject({method,url:'/api/v1/'+path,headers:{Authorization:'Bearer '+owner.token},...(body!==undefined?{payload:body}:{})});
  assert.equal(response.statusCode,status,`${method} ${path}: ${response.body}`);return response.json();
}
const point={latitude:sampleCampusGeo.camera.latitude,longitude:sampleCampusGeo.camera.longitude};
const description='Thông tin do người dùng chủ động cung cấp cho bài kiểm thử.';
try {
  const finder=await account(),loser=await account(),stranger=await account();
  const found=await request(finder,'POST','post-drafts',{type:'found',title:'Nhặt thẻ sinh viên',description,
    categoryId:'student_card',occurredAt:new Date().toISOString(),custody:'heldByFinder',privateNote:'SECRET PRIVATE NOTE',location:{kind:'point',point}},201);
  const uploadId='post-'+randomUUID();
  await admin.query(`INSERT INTO public.draft_photo_uploads(upload_id,draft_id,idempotency_key,content_type,size_bytes,sha256,
    form_fields,upload_expires_at,confirmation_expires_at,status,source_version,rendition_key,public_clues)
    VALUES ($1,$2,$3,'image/png',$4,$5,'{}',now()+interval '5 minutes',now()+interval '10 minutes','ready','source-v1','normalized-original','{}')`,
  [uploadId,found.draftId,run,bytes.length,createHash('sha256').update(bytes).digest('hex')]);
  await request(finder,'PATCH','post-drafts/'+found.draftId,{photoUploadIds:[uploadId]});
  await request(finder,'PUT',`post-drafts/${found.draftId}/verification-questions`,{questions:['Bạn có thể nêu thông tin xác minh?']});
  const savedFound=await request(finder,'GET','post-drafts/'+found.draftId);
  const review=await request(finder,'POST',`post-drafts/${found.draftId}/text-redaction-reviews`,{title:savedFound.title,description:savedFound.description},201);
  await check('document publication rejects original/unapproved rendition',async()=>{
    const result=await request(finder,'POST',`post-drafts/${found.draftId}/publications`,{textReviewId:review.reviewId},422);
    assert.equal(result.errors[0].code,'DOCUMENT_REVIEW_REQUIRED');
  });
  let job;
  await check('owner-only idempotent OCR job',async()=>{
    await request(stranger,'POST',`uploads/${uploadId}/redaction-jobs`,{},404);
    job=await request(finder,'POST',`uploads/${uploadId}/redaction-jobs`,{},202);
    const again=await request(finder,'POST',`uploads/${uploadId}/redaction-jobs`,{},202);
    assert.equal(job.jobId,again.jobId);
  });
  await check('live CPU OCR API through Core adapter and restricted Worker role',async()=>{
    const status=await createDocumentWorker(worker,storage,configuredDocumentProcessor())();
    assert.equal(status,'needsReview',JSON.stringify((await admin.query('SELECT status,review_reasons FROM public.document_processing_jobs WHERE job_id=$1',[job.jobId])).rows));
    const response=await request(finder,'GET',`uploads/${uploadId}`);
    assert.equal(response.documentProcessing.status,'needsReview');
    assert.ok(response.documentProcessing.previewUrl);
    assert.ok(!JSON.stringify(response).includes('NGUYEN'));
    const privateRow=(await admin.query('SELECT ocr_private FROM public.document_processing_jobs WHERE job_id=$1',[job.jobId])).rows[0];
    assert.ok(privateRow.ocr_private.documents.length>0);
    assert.ok(privateRow.ocr_private.full_text.length>0);
  });
  await check('RLS prevents cross-account private OCR reads',async()=>{
    const client=await core.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.document_actor',$1,true)",[stranger.id]);
      assert.equal((await client.query('SELECT job_id,ocr_private FROM public.document_processing_jobs WHERE job_id=$1',[job.jobId])).rows.length,0);
      await client.query('ROLLBACK');
    }finally{client.release();}
  });
  let foundPost;
  await check('approval rejects stale source version',async()=>{
    await admin.query("UPDATE public.draft_photo_uploads SET source_version='source-v2' WHERE upload_id=$1",[uploadId]);
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId},409);
    await admin.query("UPDATE public.draft_photo_uploads SET source_version='source-v1' WHERE upload_id=$1",[uploadId]);
  });
  await check('approval binds publication to the exact masked rendition',async()=>{
    await request(stranger,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId},404);
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:randomUUID()},409);
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId});
    foundPost=await request(finder,'POST',`post-drafts/${found.draftId}/publications`,{textReviewId:review.reviewId},201);
    const photo=(await admin.query('SELECT rendition_key FROM public.published_post_photos WHERE post_id=$1',[foundPost.postId])).rows[0];
    assert.ok(photo.rendition_key.includes('/document-'));
    assert.ok(renditions.has(photo.rendition_key));
    await request(finder,'POST',`uploads/${uploadId}/redaction-jobs`,{},409);
  });
  let lostPost;
  await check('text-only Lost stores private document fields and publishes',async()=>{
    const draft=await request(loser,'POST','post-drafts',{type:'lost',title:'Mất thẻ sinh viên',description,
      categoryId:'student_card',occurredAt:new Date().toISOString(),location:{kind:'circle',center:point,radiusM:30},
      documentDetails:{holderName:'Nguyễn Văn An',classCode:'IT2'}},201);
    assert.equal(draft.documentDetails.classCode,'IT2');
    lostPost=await request(loser,'POST',`post-drafts/${draft.draftId}/publications`,{},201);
  });
  await check('matching handles new Found and new Lost using the live RapidFuzz API',async()=>{
    const task=createMatchingWorker(worker,configuredDocumentMatcher());
    for(let i=0;i<5;i++){const outcome=await task();assert.notEqual(outcome,'retry');assert.notEqual(outcome,'failed');if(outcome==='idle')break;}
    const result=await request(loser,'GET',`me/posts/${lostPost.postId}/match-suggestions`);
    assert.equal(result.state,'ready');
    assert.ok(result.items.some(item=>item.postId===foundPost.postId),JSON.stringify(result));
    assert.ok(!JSON.stringify(result).includes('22010001'));
    assert.ok(!JSON.stringify(result).includes('SECRET PRIVATE NOTE'));
    await request(stranger,'GET',`me/posts/${lostPost.postId}/match-suggestions`,undefined,404);
    const profile=(await admin.query('SELECT profiles_private FROM public.document_post_profiles WHERE post_id=$1',[foundPost.postId])).rows[0];
    assert.ok(!JSON.stringify(profile).includes('SECRET PRIVATE NOTE'));
  });
  await check('Found event also rebuilds suggestions against existing Lost profiles',async()=>{
    await admin.query('DELETE FROM public.document_match_suggestions WHERE found_post_id=$1',[foundPost.postId]);
    await admin.query("UPDATE public.post_match_outbox SET delivery_status='queued',attempts=0 WHERE post_id=$1",[foundPost.postId]);
    assert.equal(await createMatchingWorker(worker,configuredDocumentMatcher())(),'matched');
    const result=await request(loser,'GET',`me/posts/${lostPost.postId}/match-suggestions`);
    assert.ok(result.items.some(item=>item.postId===foundPost.postId));
  });
  await check('hidden Found is removed from suggestions immediately',async()=>{
    await admin.query("UPDATE public.posts SET visibility='hidden' WHERE post_id=$1",[foundPost.postId]);
    const result=await request(loser,'GET',`me/posts/${lostPost.postId}/match-suggestions`);
    assert.equal(result.items.length,0);
  });
  await check('blocked OCR cannot be approved; failed job can be retried without a duplicate',async()=>{
    const draft=await request(loser,'POST','post-drafts',{type:'lost',title:'Mất một giấy tờ',description,
      categoryId:'student_card',occurredAt:new Date().toISOString()},201);
    const id='post-'+randomUUID();
    await admin.query(`INSERT INTO public.draft_photo_uploads(upload_id,draft_id,idempotency_key,content_type,size_bytes,sha256,
      form_fields,upload_expires_at,confirmation_expires_at,status,source_version,rendition_key,public_clues)
      SELECT $1,$2,$3,content_type,size_bytes,sha256,form_fields,upload_expires_at,confirmation_expires_at,
        status,source_version,rendition_key,public_clues FROM public.draft_photo_uploads WHERE upload_id=$4`,[id,draft.draftId,run+'blocked',uploadId]);
    const pending=await request(loser,'POST',`uploads/${id}/redaction-jobs`,{},202);
    const blocked={analyse:async()=>({metadata:{documents:[],review_reasons:['empty_ocr'],blocking_reasons:[],publication_status:'blocked'},redactedImageBase64:''})};
    assert.equal(await createDocumentWorker(worker,storage,blocked)(),'blocked');
    await request(loser,'POST',`uploads/${id}/redaction-approvals`,{jobId:pending.jobId},409);
    await admin.query("UPDATE public.document_processing_jobs SET status='queued',attempts=3 WHERE job_id=$1",[pending.jobId]);
    assert.equal(await createDocumentWorker(worker,storage,{analyse:async()=>{throw new Error('synthetic backend failure')}})(),'failed');
    const retried=await request(loser,'POST',`uploads/${id}/redaction-jobs`,{},202);
    assert.equal(retried.jobId,pending.jobId);assert.equal(retried.status,'queued');
    // Keep no pending fixture job for the next isolated run.
    await admin.query("UPDATE public.document_processing_jobs SET status='failed' WHERE job_id=$1",[pending.jobId]);
  });
  await mkdir('.local/document-integration',{recursive:true});
  await writeFile('.local/document-integration/source-synthetic.png',bytes);
  await writeFile('.local/document-integration/redacted-synthetic.webp',[...renditions.values()][0]);
  await writeFile('.local/document-integration/result-'+workerRole+'.json',JSON.stringify({passed:results.length,checks:results,environment:'PostgreSQL 17, actual core_identity/'+workerRole+', live CPU OCR + RapidFuzz APIs; in-memory rendition storage; Fastify HTTP injection',androidDeviceTested:false},null,2));
}finally{
  await app.close();
  // Keep synthetic DB evidence inside the disposable container; never delete shared app rows.
  await Promise.all([admin.end(),core.end(),worker.end()]);
}
