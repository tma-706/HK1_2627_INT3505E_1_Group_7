import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { observeResponses } from '../../security/integration/responses.mjs';
import { record } from '../../security/results.mjs';
// Run against a disposable PostgreSQL database and local Python services.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';
import { tokenDigest } from '../../../apps/core/dist/modules/identity/credentials.js';
import { registerPublicPostPhotos } from '../../../apps/core/dist/modules/posts/post-photos.js';
import { registerPostDrafts } from '../../../apps/core/dist/modules/posts/drafts.js';
import { registerDraftUploads, draftPhotoHandlers } from '../../../apps/core/dist/modules/posts/draft-images.js';
import { registerDocumentRoutes } from '../../../apps/core/dist/modules/documents/routes.js';
import { createSemanticWorker } from '../../../apps/core/dist/modules/matching/semantic-worker.js';
import { registerMatchingRoutes } from '../../../apps/core/dist/modules/matching/routes.js';
import { createDocumentWorker } from '../../../apps/core/dist/modules/documents/worker.js';
import { createMatchingWorker } from '../../../apps/core/dist/modules/matching/worker.js';
import { configuredDocumentProcessor, configuredDocumentMatcher } from '../../../apps/core/dist/modules/documents/providers.js';
import { sampleCampusGeo } from '../../../packages/post-rules/campus-geo.ts';

assert.equal(process.env.LF_DOCUMENT_TEST_DISPOSABLE,'1','Set LF_DOCUMENT_TEST_DISPOSABLE=1 for the dedicated test database.');
const require = createRequire(new URL('../../../apps/core/package.json',import.meta.url));
const { Pool } = require('pg'), Fastify = require('fastify'), sharp = require('sharp');
const config = {host:'127.0.0.1',port:Number(process.env.LF_DOCUMENT_TEST_PGPORT),database:process.env.LF_DOCUMENT_TEST_DATABASE ?? 'campus'};
assert.ok(config.port > 0);
const admin = new Pool({...config,user:'campus_admin',password:process.env.LF_DOCUMENT_TEST_ADMIN_PASSWORD});
const reader = new Pool({...config,user:'core_reader',password:'test-reader'});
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
  readAvatar: async key => renditions.get(key),
  removeVersions: async key => { renditions.delete(key); },
  signPostPreview:async key=>'https://preview.example.test/'+key, uploadEndpoint:'https://upload.example.test',
  upload:async()=>({fields:{},expiration:new Date(Date.now()+300000)}), confirmVersion:async()=> 'source-v1' };
const app = Fastify();
registerSecurityHeaders(app);
observeResponses(app, 'documents');
const identity=createIdentityService(core,randomBytes(32));
app.register(scope=>registerPostDrafts(scope,identity,'https://gateway.example.test',storage));
app.register(scope=>registerDraftUploads(scope,identity,storage));
app.register(scope=>registerDocumentRoutes(scope,identity,storage,true));
let gallery;
let duringRank;
app.register(scope => registerMatchingRoutes(scope, identity, true, true));
const runMatch = createSemanticWorker(core, {
  minScore: 0.90,
  async rank(text, candidates) {
    assert.equal(text.description, 'Mất ví da, liên hệ [đã che]');
    gallery = candidates;
    await duringRank?.();
    return candidates.map(({ postId }, index) => ({ candidatePostId: postId, score: index < 2 ? 0.97 - index * 0.01 : 0.2 }));
  },
});
registerPublicPostPhotos(app, reader, storage);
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
  let review=await request(finder,'POST',`post-drafts/${found.draftId}/text-redaction-reviews`,{title:savedFound.title,description:savedFound.description},201);
  const draftPath='post-drafts/'+found.draftId;
  const reviewPath=draftPath+'/text-redaction-reviews/'+review.reviewId;
  const original={title:savedFound.title,description:savedFound.description};
  const manual={titlePreview:savedFound.title,descriptionPreview:savedFound.description};
  const current=await request(finder,'GET',reviewPath);
  assert.equal(current.reviewId,review.reviewId);
  assert.deepEqual(await request(finder,'GET',reviewPath+'/original-text'),original);
  for (const [id,method,path,body] of [
    ['setDraftVerificationQuestions','PUT',draftPath+'/verification-questions',{questions:['Other question?']}],
    ['createDraftTextRedactionReview','POST',draftPath+'/text-redaction-reviews',original],
    ['getDraftTextRedactionReview','GET',reviewPath],
    ['getDraftOriginalText','GET',reviewPath+'/original-text'],
    ['setDraftManualRedaction','PUT',reviewPath+'/manual-redaction',manual],
    ['publishPostDraft','POST',draftPath+'/publications',{textReviewId:review.reviewId}],
  ]) {
    const denied=await request(stranger,method,path,body,404);
    assert.ok(!JSON.stringify(denied).includes(savedFound.title));
    assert.deepEqual(await request(finder,'GET',draftPath),savedFound);
    assert.deepEqual(await request(finder,'GET',reviewPath),current);
    record('access/'+id);
  }
  review=await request(finder,'PUT',reviewPath+'/manual-redaction',manual);
  assert.equal(review.mode,'manual');
  await check('document publication rejects original/unapproved rendition',async()=>{
    const result=await request(finder,'POST',`post-drafts/${found.draftId}/publications`,{textReviewId:review.reviewId},422);
    assert.equal(result.errors[0].code,'DOCUMENT_REVIEW_REQUIRED');
    record('unapproved');
  });
  let job;
  await check('owner-only idempotent OCR job',async()=>{
    await request(stranger,'POST',`uploads/${uploadId}/redaction-jobs`,{},404);
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM document_processing_jobs WHERE upload_id=$1',[uploadId])).rows[0].n,0);
    record('ocr-owner');
    job=await request(finder,'POST',`uploads/${uploadId}/redaction-jobs`,{},202);
    const again=await request(finder,'POST',`uploads/${uploadId}/redaction-jobs`,{},202);
    assert.equal(job.jobId,again.jobId);
    record('ocr-repeat');
    assert.equal((await admin.query('SELECT job_id FROM document_processing_jobs WHERE upload_id=$1',[uploadId])).rows.length,1);
    record('ocr-single');
  });
  await check('Redaction response through Core adapter and restricted Worker role',async()=>{
    const status=await createDocumentWorker(worker,storage,configuredDocumentProcessor())();
    assert.equal(status,'needsReview',JSON.stringify((await admin.query('SELECT status,review_reasons FROM public.document_processing_jobs WHERE job_id=$1',[job.jobId])).rows));
    const response=await request(finder,'GET',`uploads/${uploadId}`);
    assert.equal(response.documentProcessing.status,'needsReview');
    assert.ok(response.documentProcessing.previewUrl);
    assert.equal(response.previewUrl, null);
    assert.ok(!JSON.stringify(response).includes('NGUYEN'));
    const privateRow=(await admin.query('SELECT ocr_private FROM public.document_processing_jobs WHERE job_id=$1',[job.jobId])).rows[0];
    assert.ok(privateRow.ocr_private.documents.length>0);
    assert.ok(privateRow.ocr_private.full_text.length>0);
    record('ocr-private');
  });
  await check('Core identity cannot read raw OCR and RLS conceals another owner’s job', async () => {
    await assert.rejects(core.query('SELECT ocr_private FROM public.document_processing_jobs'), { code: '42501' });
    const client = await core.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.document_actor',$1,true)", [stranger.id]);
      assert.equal((await client.query('SELECT job_id FROM public.document_processing_jobs WHERE job_id=$1', [job.jobId])).rows.length, 0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
  record('db-grants');
  let foundPost;
  await check('approval rejects stale source version',async()=>{
    await admin.query("UPDATE public.draft_photo_uploads SET source_version='source-v2' WHERE upload_id=$1",[uploadId]);
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId},409);
    await admin.query("UPDATE public.draft_photo_uploads SET source_version='source-v1' WHERE upload_id=$1",[uploadId]);
  });
  record('stale');
  await check('approval binds publication to the exact masked rendition',async()=>{
    await request(stranger,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId},404);
    assert.equal((await request(finder,'GET',`uploads/${uploadId}`)).documentProcessing.status,'needsReview');
    record('access/approveDocumentRedaction');
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:randomUUID()},409);
    await request(finder,'POST',`uploads/${uploadId}/redaction-approvals`,{jobId:job.jobId});
    foundPost=await request(finder,'POST',`post-drafts/${found.draftId}/publications`,{textReviewId:review.reviewId},201);
    const photo=(await admin.query('SELECT rendition_key FROM public.published_post_photos WHERE post_id=$1',[foundPost.postId])).rows[0];
    assert.ok(photo.rendition_key.includes('/document-'));
    const served = await app.inject(foundPost.photos[0].url.replace('https://gateway.example.test', ''));
    assert.equal(served.statusCode, 200);
    assert.deepEqual(served.rawPayload, renditions.get(photo.rendition_key));
    record('masked');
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
  await check('matching handles new Found and new Lost using the RapidFuzz adapter',async()=>{
    const task=createMatchingWorker(worker,configuredDocumentMatcher());
    for(let i=0;i<5;i++){const outcome=await task();assert.notEqual(outcome,'retry');assert.notEqual(outcome,'failed');if(outcome==='idle')break;}
    const result=await request(loser,'GET',`me/posts/${lostPost.postId}/match-suggestions`);
    assert.equal(result.strategy, 'document_fuzzy');
    assert.equal(result.state,'ready');
    assert.ok(result.items.some(item=>item.postId===foundPost.postId),JSON.stringify(result));
    assert.ok(!JSON.stringify(result).includes('22010001'));
    assert.ok(!JSON.stringify(result).includes('SECRET PRIVATE NOTE'));
    record('suggestions-private');
    await request(stranger,'GET',`me/posts/${lostPost.postId}/match-suggestions`,undefined,404);
    record('suggestions-owner');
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
  await check('matching worker with an expired lease cannot replace a saved result', async () => {
    await admin.query("UPDATE public.post_match_outbox SET delivery_status='queued',attempts=0 WHERE post_id=$1", [foundPost.postId]);
    const before = await admin.query('SELECT score,updated_at FROM public.document_match_suggestions WHERE found_post_id=$1', [foundPost.postId]);
    const matcher = configuredDocumentMatcher();
    if (process.env.LF_SECURITY_SUITE === '1') {
      const original = globalThis.fetch;
      let ranked = false;
      globalThis.fetch = async (url,init) => {
        if (!String(url).endsWith('/v1/rank')) return original(url,init);
        ranked = true;
        return Response.json({ matcherVersion:'document-fuzzy-v2', items:null });
      };
      try {
        assert.equal(await createMatchingWorker(worker,matcher)(), 'retry');
        assert.ok(ranked);
        const saved = await admin.query('SELECT score,updated_at FROM document_match_suggestions WHERE found_post_id=$1', [foundPost.postId]);
        assert.ok(saved.rowCount);
        assert.deepEqual(saved.rows,before.rows);
        record('rank-state');
      } finally { globalThis.fetch = original; }
      await admin.query("UPDATE post_match_outbox SET attempts=0,next_attempt_at='-infinity' WHERE post_id=$1", [foundPost.postId]);
    }
    const expiredWorker = createMatchingWorker(worker, {
      ...matcher,
      async rank() {
        await admin.query("UPDATE public.post_match_outbox SET lease_until=now()-interval '1 second' WHERE post_id=$1", [foundPost.postId]);
        return { items: [] };
      },
    });
    assert.equal(await expiredWorker(), 'stale');
    const after = await admin.query('SELECT score,updated_at FROM public.document_match_suggestions WHERE found_post_id=$1', [foundPost.postId]);
    assert.deepEqual(after.rows, before.rows);
    assert.equal(await createMatchingWorker(worker, matcher)(), 'matched');
  });

  await check('ranking a stale Found revision preserves a concurrently updated suggestion', async () => {
    await admin.query("UPDATE public.post_match_outbox SET delivery_status='queued',attempts=0 WHERE post_id=$1", [lostPost.postId]);
    const matcher = configuredDocumentMatcher();
    const task = createMatchingWorker(worker, {
      ...matcher,
      async rank(_query, candidates) {
        assert.ok(candidates.some(candidate => candidate.postId === foundPost.postId));
        await admin.query(`WITH changed AS (
          UPDATE public.post_drafts SET revision=revision+1 WHERE published_post_id=$1 RETURNING revision
        ) UPDATE public.document_match_suggestions SET found_revision=(SELECT revision FROM changed),score=99
          WHERE found_post_id=$1 AND lost_post_id=$2`, [foundPost.postId, lostPost.postId]);
        return { items: [] };
      },
    });
    assert.equal(await task(), 'matched');
    const result = await request(loser, 'GET', `me/posts/${lostPost.postId}/match-suggestions`);
    assert.equal(result.items.find(item => item.postId === foundPost.postId)?.score, 99);
  });

  await check('uncategorized Lost uses SigLIP, excludes document posts, and trims galleries above 200', async () => {
    const draft = await request(loser, 'POST', 'post-drafts', { type: 'lost', title: 'Ví da',
      description: 'Mất ví da, liên hệ owner@example.test', occurredAt: new Date().toISOString(),
      location: { kind: 'circle', center: point, radiusM: 30 } }, 201);
    const lost = await request(loser, 'POST', `post-drafts/${draft.draftId}/publications`, {}, 201);
    assert.equal(lost.categoryId, 'uncategorized');
    await admin.query(`INSERT INTO public.posts (post_id,type,title,description,category_id,area_id,occurred_at,
      published_at,status,visibility,author_display_name,share_url,custody,author_account_id)
      SELECT $1||g, 'found', 'Ví tổng hợp '||g, 'Bài báo nhặt đồ trong khuôn viên.', 'wallet',
        $2, now(), now()+(g * interval '1 second'), 'open', 'visible', 'Synthetic', 'https://example.test/found',
        'heldByFinder', $3 FROM generate_series(1,205) g`, [run, foundPost.areaId, finder.id]);
    const path = `me/posts/${lost.postId}/match-suggestions`;
    duringRank = async () => {
      await admin.query("UPDATE public.posts SET visibility='hidden' WHERE post_id=$1", [run + '205']);
    };
    await admin.query("UPDATE public.post_match_outbox SET next_attempt_at='-infinity' WHERE post_id=$1", [lost.postId]);
    let invoked = false;
    const count = async () => (await admin.query('SELECT count(*) FROM notifications')).rows[0].count;
    const initial = await count();
    const incomplete = createSemanticWorker(core, {minScore:0.9, rank:async () => { invoked = true; return []; }});
    assert.equal(await incomplete(), 'queued');
    assert.ok(invoked);
    assert.equal(await count(), initial);
    const queued = await admin.query("UPDATE post_match_outbox SET next_attempt_at='-infinity' WHERE post_id=$1 AND delivery_status='queued' RETURNING attempts", [lost.postId]);
    assert.deepEqual(queued.rows,[{attempts:1}]);
    record('semantic-state');
    assert.equal(await runMatch(), 'completed');
    const result = await request(loser, 'GET', path);
    duringRank = undefined;
    assert.equal(result.strategy, 'semantic');
    assert.equal(result.state, 'ready');
    assert.equal(gallery.length, 200);
    assert.equal(gallery[0].postId, run + '205');
    assert.match(gallery[0].description, /Ví tổng hợp 205/);
    assert.ok(!gallery.some(item => item.postId === foundPost.postId));
    assert.deepEqual(result.items.map(item => item.postId), [run + '204']);
    await request(stranger, 'GET', path, undefined, 404);
  });

  record('gallery');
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
    const expired = { analyse: async () => {
      await admin.query("UPDATE public.document_processing_jobs SET lease_until=now()-interval '1 second' WHERE job_id=$1", [pending.jobId]);
      return { metadata: { documents: [], publication_status: 'needs_review', review_reasons: [], blocking_reasons: [] },
        redactedImageBase64: bytes.toString('base64') };
    } };
    const savedKeys = [...renditions.keys()];
    if (process.env.LF_SECURITY_SUITE === '1') {
      const original = globalThis.fetch;
      globalThis.fetch = async () => Response.json({policyVersion:'document-redaction-v2',metadata:null});
      try {
        assert.equal(await createDocumentWorker(worker,storage,configuredDocumentProcessor())(),'retry');
        assert.deepEqual([...renditions.keys()],savedKeys);
        const state = await admin.query('SELECT status,rendition_key FROM document_processing_jobs WHERE job_id=$1',[pending.jobId]);
        assert.deepEqual(state.rows,[{status:'queued',rendition_key:null}]);
        await request(loser,'POST',`uploads/${id}/redaction-approvals`,{jobId:pending.jobId},409);
        record('ocr-state');
      } finally { globalThis.fetch = original; }
      await admin.query("UPDATE document_processing_jobs SET attempts=0,next_attempt_at='-infinity' WHERE job_id=$1",[pending.jobId]);
    }
    assert.equal(await createDocumentWorker(worker, storage, expired)(), 'stale');
    assert.deepEqual([...renditions.keys()], savedKeys);
    assert.equal(await createDocumentWorker(worker,storage,blocked)(),'blocked');
    await request(loser,'POST',`uploads/${id}/redaction-approvals`,{jobId:pending.jobId},409);
    await admin.query("UPDATE public.document_processing_jobs SET status='queued',attempts=3 WHERE job_id=$1",[pending.jobId]);
    assert.equal(await createDocumentWorker(worker,storage,{analyse:async()=>{throw new Error('synthetic backend failure')}})(),'failed');
    const retried=await request(loser,'POST',`uploads/${id}/redaction-jobs`,{},202);
    assert.equal(retried.jobId,pending.jobId);assert.equal(retried.status,'queued');
    record('worker-retry');
    // Keep no pending fixture job for the next isolated run.
    await admin.query("UPDATE public.document_processing_jobs SET status='failed' WHERE job_id=$1",[pending.jobId]);
  });
  console.log(`Passed ${results.length} checks with ${workerRole}`);
}finally{
  await app.close();
  // Keep synthetic DB evidence inside the disposable container; never delete shared app rows.
  await Promise.all([admin.end(), reader.end(), core.end(), worker.end()]);
}
