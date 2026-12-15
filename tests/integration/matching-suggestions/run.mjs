import { registerSecurityHeaders } from '../../../apps/core/dist/application/security-headers.js';
import { capture } from '../../security/zap/capture.mjs';
import { record, verify } from '../../security/results.mjs';
// Build Core and apply db/init-local.sql to the disposable matching_test database before running.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';
import { tokenDigest } from '../../../apps/core/dist/modules/identity/credentials.js';
import { createSemanticWorker } from '../../../apps/core/dist/modules/matching/semantic-worker.js';
import { registerMatchingRoutes } from '../../../apps/core/dist/modules/matching/routes.js';
import { registerDismissalRoutes } from '../../../apps/core/dist/modules/posts/dismissal-routes.js';
import { registerPosts } from '../../../apps/core/dist/modules/posts/feed.js';
import { registerPostDrafts } from '../../../apps/core/dist/modules/posts/drafts.js';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';

const port = Number(process.env.LF_MATCH_TEST_PGPORT);
assert.ok(Number.isInteger(port) && port > 0, 'Set LF_MATCH_TEST_PGPORT for a disposable matching_test database.');
const require = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const { Pool } = require('pg');
const Fastify = require('fastify');
const config = { host: '127.0.0.1', port, database: 'matching_test' };
const admin = new Pool({ ...config, user: 'campus_admin', password: process.env.LF_MATCH_TEST_ADMIN_PASSWORD });
const reader = new Pool({ ...config, user: 'core_reader', password: 'test-reader' });
const core = new Pool({ ...config, user: 'core_identity', password: 'test-identity' });

const app = Fastify();
registerSecurityHeaders(app);
capture(app,'matching');
const identity = createIdentityService(core, randomBytes(32));
const origin = 'https://example.test';
let duringRank;
let rankedIds;
let rankingInput;
app.register(scope => registerMatchingRoutes(scope, identity, true, true));
const runMatch = createSemanticWorker(core, {
  minScore: 0.9,
  async rank(query, candidates) {
    rankingInput = { query, candidates };
    rankedIds = candidates.map(item => item.postId);
    await duringRank?.();
    return candidates.map(item => ({
      candidatePostId: item.postId, score: item.title.includes(marker) ? 0.95 : 0.2,
    }));
  },
});
app.register(scope => registerDismissalRoutes(scope, identity));
app.register(scope => registerPostDrafts(scope, identity, origin));
registerPosts(app, reader, 'test-cursor-secret', origin, identity);

// A random UUID can contain nine consecutive digits and trigger contact masking.
const marker = randomUUID().replace(/[0-9]/g, digit => String.fromCharCode(103 + Number(digit)));
async function account() {
  const id = randomUUID(), token = randomBytes(32).toString('base64url');
  await admin.query(`INSERT INTO public.identity_accounts(account_id,email_normalized,password_hash,verified_at)
    VALUES ($1,$2,'synthetic-no-login',now())`, [id, `${id}@example.test`]);
  await admin.query(`INSERT INTO public.identity_sessions(token_digest,account_id,issued_at,expires_at)
    VALUES ($1,$2,now(),now()+interval '8 hours')`, [tokenDigest(token), id]);
  return { id, token };
}
async function post(owner, type, category, label, age = 0) {
  const id = randomUUID();
  await admin.query(`INSERT INTO public.posts
    (post_id,type,title,description,category_id,area_id,occurred_at,published_at,
      status,visibility,author_display_name,share_url,custody,author_account_id)
    VALUES ($1,$2,$3,'Synthetic test post description',$4,'vnu-xuan-thuy',now(),now()-$5*interval '1 second',
      'open','visible','Test','https://example.test/post',$6,$7)`,
  [id, type, marker + ' ' + label, category, age, type === 'found' ? 'heldByFinder' : null, owner.id]);
  return id;
}
async function reject(owner, foundId) {
  await admin.query(`INSERT INTO public.post_interactions
    (interaction_kind,interaction_id,post_id,post_type,sender_account_id,status)
    VALUES ('claim',$1,$2,'found',$3,'rejected')`, [randomUUID(), foundId, owner.id]);
}
async function request(owner, method, path, status = 200, payload) {
  const response = await app.inject({
    method, url: '/api/v1/' + path,
    headers: owner ? { Authorization: 'Bearer ' + owner.token } : {},
    payload,
  });
  assert.equal(response.statusCode, status, `${method} ${path}: ${response.body}`);
  return response.body ? response.json() : undefined;
}
async function matchLost(postId) {
  await admin.query(`INSERT INTO public.post_match_outbox (event_id,post_id,revision,next_attempt_at)
    VALUES (gen_random_uuid(),$1,1,'-infinity')
    ON CONFLICT (post_id,revision) DO UPDATE SET delivery_status='queued',next_attempt_at='-infinity'`, [postId]);
  assert.equal(await runMatch(), 'completed');
}
const ids = page => page.items.map(item => item.postId);
const suggestions = id => `me/posts/${id}/match-suggestions`;
const dismissal = id => `me/dismissed-found-posts/${id}`;

try {
  const owner = await account(), finder = await account(), stranger = await account();
  const lost = await post(owner, 'lost', 'wallet', 'Lost');
  const strangerLost = await post(stranger, 'lost', 'wallet', 'Other account Lost');
  const found = await post(finder, 'found', 'wallet', 'Found');
  const other = await post(finder, 'found', 'wallet', 'Other', 30);
  const self = await post(owner, 'found', 'wallet', 'Self', 60);
  const feed = `posts?type=found&q=${marker}&limit=1`;

  if (process.env.LF_SECURITY_SUITE==='1') await verify('CWE-89/search',async ()=>{
    // Observe the driver boundary while executing the real query with the reader role.
    const search=Fastify();
    const calls=[];
    const db={query(sql,args) {
      calls.push({sql,args});
      return reader.query(sql,args);
    }};
    registerPosts(search,db,'fixture',origin);
    const title=marker+" O'Brien 50%_ví";
    let statement;
    try {
      await admin.query('UPDATE posts SET title=$1 WHERE post_id=$2',[title,found]);
      for (const [q,categoryId,areaId,expected] of [
        ['Brien 50','wallet','vnu-xuan-thuy',[found]],
        [title,'wallet','vnu-xuan-thuy',[found]],
        [marker+" O'Brien 50%_khác",'wallet','vnu-xuan-thuy',[]],
        [title,"owner's bag",'vnu-xuan-thuy',[]],
        [title,'wallet',"O'Brien Hall",[]],
      ]) {
        calls.length=0;
        const res=await search.inject({url:'/api/v1/posts',query:{q,categoryId,areaId,type:'found'}});
        assert.equal(res.statusCode,200);
        const {sql,args}=calls[0];
        statement??=sql;
        assert.equal(sql,statement);
        assert.deepEqual(args.slice(0,4),[q,'found',categoryId,areaId]);
        for (const value of [q,categoryId,areaId]) assert.ok(!sql.includes(value));
        assert.deepEqual(ids(res.json()),expected);
      }
    } finally {
      await search.close();
      await admin.query('UPDATE posts SET title=$1 WHERE post_id=$2',[marker+' Found',found]);
    }
  });

  const oldDefault = 'Bài báo nhặt đồ trong khuôn viên.';
  const note = 'Mouse with a scratch, contact test@example.test';
  await admin.query("UPDATE posts SET description = '', private_note = $2 WHERE post_id = $1", [found, note]);
  await admin.query('UPDATE posts SET description = $2 WHERE post_id = $1', [other, oldDefault]);
  const { latitude, longitude } = sampleCampusGeo.camera;
  const draftInput = {
    type: 'found', title: 'Mouse', occurredAt: new Date().toISOString(), custody: 'heldByFinder',
    privateNote: note, location: { kind: 'point', point: { latitude, longitude } },
  };
  for (const description of ['', oldDefault]) {
    const draft = await request(finder, 'POST', 'post-drafts', 201, { ...draftInput, description });
    assert.equal(draft.description, '');
    assert.equal(draft.privateNote, note);
    const draftPath = `post-drafts/${draft.draftId}`;
    const uploadId = 'post-' + randomUUID();
    await admin.query(`INSERT INTO public.draft_photo_uploads
      (upload_id, draft_id, idempotency_key, content_type, size_bytes, sha256, form_fields, upload_expires_at,
        confirmation_expires_at, status, source_version, rendition_key, public_clues)
      VALUES ($1,$2,$1,'image/png',1,repeat('a',64),'{}',now()+interval '1 hour',now()+interval '2 hours',
        'ready','fixture-v1',$1,'{}')`, [uploadId, draft.draftId]);
    await request(finder, 'PATCH', draftPath, 200, { photoUploadIds: [uploadId] });
    await request(finder, 'PUT', draftPath + '/verification-questions', 200, { questions: ['What is on the underside?'] });
    const path = draftPath + '/text-redaction-reviews';
    const review = await request(finder, 'POST', path, 201, { title: draft.title, description });
    assert.equal(review.descriptionPreview, '');
    assert.equal(review.publishable, true);
    const manual = await request(finder, 'PUT', `${path}/${review.reviewId}/manual-redaction`, 200,
      { titlePreview: draft.title, descriptionPreview: '' });
    assert.equal(manual.descriptionPreview, '');
    assert.equal(manual.publishable, true);
    const published = await request(finder, 'POST', draftPath + '/publications', 201, { textReviewId: manual.reviewId });
    assert.equal(published.description, '');
    assert.equal(published.privateNote, note);
    const publicView = await request(undefined, 'GET', 'posts/' + published.postId);
    assert.equal(publicView.description, '');
    assert.ok(!Object.hasOwn(publicView, 'privateNote'));
  }
  await request(owner, 'POST', 'post-drafts', 400, { type: 'lost', title: 'Mouse', occurredAt: draftInput.occurredAt, description: '' });

  const circle = 'posts?type=found&searchLat=21.0383464&searchLng=105.7833447&searchRadiusM=50';
  assert.ok(!ids(await request(undefined, 'GET', circle)).includes(found));
  await admin.query("UPDATE posts SET public_subarea_id='xuan-thuy-library' WHERE post_id=$1", [found]);
  assert.ok(ids(await request(undefined, 'GET', circle)).includes(found));
  assert.ok(ids(await request(owner, 'GET', circle)).includes(found));
  console.log('PASS public area opt-in for guests and members');
  assert.deepEqual(ids(await request(owner, 'GET', suggestions(lost))), []);
  assert.equal(rankingInput, undefined);
  await matchLost(strangerLost);
  await matchLost(lost);
  const initial = await request(owner, 'GET', suggestions(lost));
  assert.ok(ids(initial).includes(found));
  assert.ok(!rankedIds.includes(self));
  assert.equal(rankingInput.query.title, marker + ' Lost');
  assert.equal(rankingInput.query.description, 'Synthetic test post description');
  assert.equal(rankingInput.candidates.find(item => item.postId === found).description,
    'Mouse with a scratch, contact [đã che]');
  assert.equal(rankingInput.candidates.find(item => item.postId === other).description, marker + ' Other');
  const publicFound = await request(undefined, 'GET', 'posts/' + found);
  assert.equal(publicFound.description, '');
  assert.ok(!Object.hasOwn(publicFound, 'privateNote'));
  record('detail-private');
  const page = await request(undefined, 'GET', 'posts?type=found&q=' + marker + '&limit=50');
  assert.ok(ids(page).includes(found));
  assert.ok(page.items.length <= 50);
  assert.ok(!JSON.stringify(page).includes(note));
  assert.ok(page.items.every(item => !Object.hasOwn(item, 'privateNote')));
  record('feed-private');
  await request(undefined, 'GET', 'posts?limit=51', 400);
  record('feed-limit');
  console.log('PASS Found description cleanup and private, masked descriptions used for ranking');
  await request(undefined, 'PUT', dismissal(found), 401);
  await request(owner, 'PUT', dismissal(lost), 404);
  await request(owner, 'PUT', dismissal(self), 404);
  await request(owner, 'PUT', dismissal(found), 204);
  await request(owner, 'PUT', dismissal(found), 204);
  assert.ok(!ids(await request(owner, 'GET', suggestions(lost))).includes(found));
  await matchLost(lost);
  assert.ok(!rankedIds.includes(found));
  assert.ok(ids(await request(stranger, 'GET', suggestions(strangerLost))).includes(found));
  const ownerPage = await request(owner, 'GET', feed);
  assert.deepEqual(ids(ownerPage), [other]);
  assert.ok(ownerPage.nextCursor);
  await request(stranger, 'GET', feed + '&cursor=' + ownerPage.nextCursor, 400);
  record('dismissal');
  assert.deepEqual(ids(await request(undefined, 'GET', feed)), [found]);
  assert.deepEqual(ids(await request(stranger, 'GET', feed)), [found]);
  assert.equal((await request(owner, 'GET', 'posts/' + found)).postId, found);

  await request(stranger, 'DELETE', dismissal(found), 204);
  assert.deepEqual(ids(await request(owner, 'GET', feed)), [other]);
  record('restore');
  await request(owner, 'DELETE', dismissal(found), 204);
  await request(owner, 'DELETE', dismissal(found), 204);
  assert.deepEqual(ids(await request(owner, 'GET', feed)), [found]);
  assert.ok(ids(await request(owner, 'GET', suggestions(lost))).includes(found));
  duringRank = () => request(owner, 'PUT', dismissal(found), 204);
  await matchLost(lost);
  assert.ok(!ids(await request(owner, 'GET', suggestions(lost))).includes(found));
  assert.ok(rankedIds.includes(found));
  duringRank = undefined;
  await request(owner, 'DELETE', dismissal(found), 204);
  console.log('PASS dismiss and restore across suggestions and feed, with account isolation');

  duringRank = () => reject(owner, found);
  await matchLost(lost);
  assert.ok(!ids(await request(owner, 'GET', suggestions(lost))).includes(found));
  assert.ok(rankedIds.includes(found));
  duringRank = undefined;
  await request(owner, 'GET', suggestions(lost));
  await matchLost(lost);
  assert.ok(!rankedIds.includes(found));
  assert.ok(ids(await request(stranger, 'GET', suggestions(strangerLost))).includes(found));
  assert.deepEqual(ids(await request(owner, 'GET', feed)), [found]);
  console.log('PASS semantic excludes rejected Found before and after ranking');

  const claimed = await post(finder, 'found', 'other', 'Already claimed');
  const activeId = randomUUID();
  await admin.query(`INSERT INTO public.post_interactions
    (interaction_kind,interaction_id,post_id,post_type,sender_account_id,status)
    VALUES ('claim',$1,$2,'found',$3,'pending')`, [activeId, claimed, owner.id]);
  await matchLost(strangerLost);
  await matchLost(lost);
  assert.ok(!ids(await request(owner, 'GET', suggestions(lost))).includes(claimed));
  assert.ok(ids(await request(stranger, 'GET', suggestions(strangerLost))).includes(claimed));
  await admin.query("UPDATE public.post_interactions SET status='approved' WHERE interaction_id=$1", [activeId]);
  assert.ok(!ids(await request(owner, 'GET', suggestions(lost))).includes(claimed));
  assert.ok(ids(await request(stranger, 'GET', suggestions(strangerLost))).includes(claimed));
  console.log('PASS pending and approved claims excluded for their sender while the Found post remains open');

  const lostDoc = await post(owner, 'lost', 'student_card', 'Lost card');
  const foundDoc = await post(finder, 'found', 'student_card', 'Found card');
  await admin.query(`INSERT INTO public.post_drafts
    (draft_id,account_id,type,title,description,category_id,occurred_at,custody,published_post_id)
    SELECT gen_random_uuid(),author_account_id,type,title,description,category_id,occurred_at,custody,post_id
    FROM public.posts WHERE post_id = ANY($1::text[])`, [[lostDoc, foundDoc]]);
  await admin.query(`INSERT INTO public.post_match_outbox (event_id,post_id,revision,delivery_status)
    VALUES ($1,$2,1,'completed')`, [randomUUID(), lostDoc]);
  await admin.query(`INSERT INTO public.document_post_profiles (post_id,account_id,revision,category_id,post_type,state)
    VALUES ($1,$2,1,'student_card','lost','ready')`, [lostDoc, owner.id]);
  await admin.query(`INSERT INTO public.document_match_suggestions
    (lost_post_id,found_post_id,lost_account_id,lost_revision,found_revision,score,evidence_level,
      matched_fields,conflicting_fields,matcher_version)
    VALUES ($1,$2,$3,1,1,98,'strong','{}','{}','test')`, [lostDoc, foundDoc, owner.id]);
  assert.deepEqual(ids(await request(owner, 'GET', suggestions(lostDoc))), [foundDoc]);
  await request(owner, 'PUT', dismissal(foundDoc), 204);
  assert.deepEqual(ids(await request(owner, 'GET', suggestions(lostDoc))), []);
  await request(owner, 'DELETE', dismissal(foundDoc), 204);
  assert.deepEqual(ids(await request(owner, 'GET', suggestions(lostDoc))), [foundDoc]);
  await reject(owner, foundDoc);
  assert.deepEqual(ids(await request(owner, 'GET', suggestions(lostDoc))), []);
  console.log('PASS persisted document suggestions respect dismissal, restoration and rejection');
} finally {
  await app.close();
  await Promise.all([admin.end(), reader.end(), core.end()]);
}
