import { record } from '../../security/results.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createIdentityService } from '../../../apps/core/dist/modules/identity/service.js';
import { tokenDigest } from '../../../apps/core/dist/modules/identity/credentials.js';
import { registerClaimRoutes } from '../../../apps/core/dist/modules/claims/claim-routes.js';
import { registerConversationRoutes } from '../../../apps/core/dist/modules/conversations/conversation-routes.js';
import { registerAvatarUploads } from '../../../apps/core/dist/modules/profile/media.js';
import { registerDraftUploads, draftPhotoHandlers } from '../../../apps/core/dist/modules/posts/draft-images.js';
import { registerPostDrafts } from '../../../apps/core/dist/modules/posts/drafts.js';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';
import { registerMyPosts } from '../../../apps/core/dist/modules/posts/my-posts.js';
import { registerPublicPostPhotos } from '../../../apps/core/dist/modules/posts/post-photos.js';
import { registerPostReturns } from '../../../apps/core/dist/modules/posts/post-return-routes.js';

const require = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const { Pool } = require('pg');
const port = Number(process.env.LF_MATCH_TEST_PGPORT);
assert.ok(port > 0 && process.env.LF_MATCH_TEST_ADMIN_PASSWORD);
const pool = (user, password) => new Pool({ host: '127.0.0.1', port, database: 'matching_test', user, password });
const admin = pool('campus_admin', process.env.LF_MATCH_TEST_ADMIN_PASSWORD);
const core = pool('core_identity', 'test-identity');
const worker = pool('identity_worker', 'test-worker');
const app = require('fastify')();
const identity = createIdentityService(core, randomBytes(32));
app.register(scope => registerClaimRoutes(scope, identity, 'cursor', 'https://example.test'));
app.register(scope => registerConversationRoutes(scope, identity, 'cursor'));
app.register(scope => registerPostDrafts(scope, identity, 'https://example.test'));
app.register(scope => registerPostReturns(scope, identity));
// Exercise the actual upload routes and PostgreSQL roles without issuing external storage requests.
const photoBytes = Buffer.from('524946461a000000574542505650384c0d0000002f000000000710fd8ffe070000', 'hex');
const storage = {
  uploadEndpoint: 'https://example.test/upload',
  upload: async () => ({ fields: {}, expiration: new Date(Date.now() + 240000) }),
  confirmVersion: async () => 'synthetic-version',
  readAvatar: async key => key === 'renditions/posts/workflow.webp' ? photoBytes : null,
  signPostPreview: async () => 'https://example.test/_media/preview?token=synthetic',
};
app.register(scope => registerMyPosts(scope, identity, 'cursor', 'https://example.test', storage));
app.register(scope => registerPublicPostPhotos(scope, core, storage));
app.register(scope => registerAvatarUploads(scope, identity, storage, draftPhotoHandlers(identity, storage)));
app.register(scope => registerDraftUploads(scope, identity, storage));

async function account(id) {
  const token = randomBytes(32).toString('base64url');
  if (!id) {
    id = randomUUID();
    await admin.query("INSERT INTO identity_accounts(account_id,email_normalized,password_hash,verified_at) VALUES ($1,$2,'test',now())",
      [id, id + '@example.test']);
  }
  await admin.query("INSERT INTO identity_sessions(token_digest,account_id,issued_at,expires_at) VALUES ($1,$2,now(),now()+interval '8 hours')",
    [tokenDigest(token), id]);
  return { id, token };
}
async function request(user, method, path, payload, status = 200) {
  const response = await app.inject({ method, url: '/api/v1/' + path, payload,
    headers: { authorization: 'Bearer ' + user.token } });
  assert.equal(response.statusCode, status, method + ' ' + path + ' ' + response.body);
  return response.json();
}
const get = (user, path) => request(user, 'GET', path);
const agree = (user, chat, step, status) => request(user, 'PUT', chat + '/handover-agreement', { step }, status);
const start = (user, post, status) => request(user, 'POST', post + '/closures', { reason: 'returnedViaApp' }, status);
const confirm = (user, post, requestId, status) => request(user, 'POST', post + '/return-confirmations', { requestId }, status);
const cancel = (user, post, id) => request(user, 'PUT', post + '/return-requests/' + id + '/my-cancellation', { agreed: true });
const inbox = async user => (await get(user, 'me/notifications')).items;
async function match(author, sender) {
  const id = randomUUID(), questionId = randomUUID(), post = 'posts/' + id;
  await admin.query(`INSERT INTO posts(post_id,type,title,description,category_id,area_id,occurred_at,published_at,
    status,visibility,author_display_name,share_url,custody,author_account_id)
    VALUES ($1,'found','Found','Test item','other','vnu-xuan-thuy',now(),now(),'open','visible','Test',
      'https://example.test/post','heldByFinder',$2)`, [id, author.id]);
  await admin.query("INSERT INTO published_verification_questions(post_id,position,question_id,text) VALUES ($1,1,$2,'Color?')", [id, questionId]);
  const chat = await approveClaim(author, sender, post, questionId);
  return { id, post, chat, questionId };
}
async function submitClaim(sender, post, questionId, expected = 201) {
  return request(sender, 'POST', post + '/claims', { answers: [{ questionId, answer: 'blue' }] }, expected);
}
async function approveClaim(author, sender, post, questionId) {
  const claim = await submitClaim(sender, post, questionId);
  const decision = await request(author, 'POST', post + '/claims/' + claim.claimId + '/decisions', { decision: 'approve' });
  assert.ok(decision.conversationId);
  return 'conversations/' + decision.conversationId;
}

try {
  const old = await account('00000000-0000-0000-0000-000000000001');
  const pending = await get(old, 'conversations/legacy-pending');
  assert.ok(pending.awaitingMyHandoverAgreement && pending.returnActions.activeReturnRequestId);
  assert.equal((await get(old, 'conversations/legacy-done')).mode, 'readWrite');
  assert.deepEqual((await inbox(old)).map(n => n.event).sort(), ['newClaim', 'returnReminder']);
  const claim = await get(old, 'posts/legacy-pending/claims/legacy-pending');
  assert.equal(claim.answers[0].answer, 'Legacy answer');
  assert.equal((await get(old, 'me/claims?role=received&limit=1')).items.length, 1);
  const page = await get(old, 'me/notifications?limit=1');
  assert.ok(page.nextCursor);
  const next = await get(old, 'me/notifications?limit=1&cursor=' + encodeURIComponent(page.nextCursor));
  assert.notEqual(next.items[0].notificationId, page.items[0].notificationId);
  assert.equal(next.nextCursor, null);
  record('inbox-page');
  assert.equal((await admin.query("SELECT delivery_status FROM post_match_outbox WHERE post_id='legacy-pending'")).rows[0].delivery_status, 'skipped');
  await assert.rejects(admin.query("UPDATE posts SET status='open' WHERE post_id='legacy-pending'"), { code: '23514' });
  console.log('PASS upgrade, legacy permissions, deferred consistency check and queue migration');

  const a = await account(), b = await account(), outsider = await account();
  for (const [type, status] of [['lost', 'open'], ['found', 'open'], ['found', 'closed']]) {
    const postId = randomUUID(), imageId = randomUUID();
    await admin.query(`INSERT INTO posts(post_id,type,title,description,category_id,area_id,occurred_at,published_at,
      status,visibility,author_display_name,share_url,custody,author_account_id)
      VALUES ($1,$2,'Workflow photo','Test photo','other','vnu-xuan-thuy',now(),now(),$3,'visible','Test',
        'https://example.test/post',$4,$5)`, [postId, type, status, type === 'found' ? 'heldByFinder' : null, a.id]);
    await admin.query(`INSERT INTO published_post_photos (post_id,image_id,position,rendition_key)
      VALUES ($1,$2,1,'renditions/posts/workflow.webp')`, [postId, imageId]);
    const list = await get(a, 'me/posts?type=' + type);
    const item = list.items.find(post => post.postId === postId);
    assert.deepEqual(item.photos.map(photo => photo.imageId), [imageId]);
    const detail = await get(a, 'me/posts/' + postId);
    assert.deepEqual(detail.photos, item.photos);
    const photoPath = '/api/v1/me/posts/' + postId + '/photos/' + imageId;
    const image = await app.inject({ url: photoPath, headers: { authorization: 'Bearer ' + a.token } });
    assert.equal(image.statusCode, 200);
    assert.equal(image.headers['content-type'], 'image/webp');
    assert.equal(image.headers['cache-control'], 'no-store');
    assert.deepEqual(image.rawPayload, photoBytes);
    assert.equal((await app.inject({ url: photoPath, headers: { authorization: 'Bearer ' + outsider.token } })).statusCode, 404);
    assert.equal((await app.inject({ url: photoPath })).statusCode, 401);
    const publicPhoto = await app.inject({ url: '/api/v1/posts/' + postId + '/photos/' + imageId });
    assert.equal(publicPhoto.statusCode, type === 'found' && status === 'open' ? 200 : 404);
  }
  record('owner-photo');
  record('photo-cache');
  console.log('PASS owner photos for Lost and Found in and out of the public feed');
  const { latitude, longitude } = sampleCampusGeo.camera;
  for (const document of [false, true]) {
    const draft = await request(a, 'POST', 'post-drafts', {
      type: 'lost', title: document ? 'Mất thẻ sinh viên' : 'Mất ví da',
      description: 'Thông tin do người dùng cung cấp cho bài kiểm thử.',
      occurredAt: new Date().toISOString(), location: { kind: 'circle', center: { latitude, longitude }, radiusM: 30 },
      ...(document && { categoryId: 'student_card', documentDetails: { holderName: 'Test User', classCode: 'IT2' } }),
    }, 201);
    if (!document) {
      const draftPath = 'post-drafts/' + draft.draftId;
      const saved = await get(a, draftPath);
      await request(outsider, 'GET', draftPath, undefined, 404);
      record('draft-read');
      await request(outsider, 'PATCH', draftPath, {title:'Other title'}, 404);
      assert.deepEqual(await get(a, draftPath), saved);
      record('draft-write');
      for (const path of ['me/uploads', 'post-drafts/' + draft.draftId + '/uploads']) {
        const grant = () => app.inject({
          method: 'POST', url: '/api/v1/' + path,
          headers: { authorization: 'Bearer ' + a.token, 'idempotency-key': 'test-036' },
          payload: { contentType: 'image/png', sizeBytes: 42, sha256: 'a'.repeat(64),
            ...(path === 'me/uploads' && { purpose: 'avatar' }) },
        });
        const firstGrant = await grant();
        assert.equal(firstGrant.statusCode, 201, firstGrant.body);
        const { uploadId } = firstGrant.json();
        assert.equal((await grant()).json().uploadId, uploadId);
        const url = 'uploads/' + uploadId;
        assert.equal((await get(a, url)).status, 'pendingUpload');
        await request(outsider, 'GET', url, undefined, 404);
        if (path !== 'me/uploads') {
          const original = storage.confirmVersion;
          storage.confirmVersion = async () => null;
          try {
            await request(a, 'POST', url + '/confirmations', {}, 422);
            assert.equal((await get(a, url)).status, 'pendingUpload');
            const row = await admin.query('SELECT status,source_version FROM draft_photo_uploads WHERE upload_id=$1', [uploadId]);
            assert.deepEqual(row.rows, [{ status:'pendingUpload', source_version:null }]);
            record('storage-state');
          } finally { storage.confirmVersion = original; }
        }
        assert.equal((await request(a, 'POST', url + '/confirmations', {}, 202)).status, 'processing');
      }
      record('upload-owner');
      console.log('PASS 036 avatar and draft photo grants, retry, isolation and confirmation');
    }
    const published = await request(a, 'POST', 'post-drafts/' + draft.draftId + '/publications', {}, 201);
    if (!document) {
      const path = 'me/posts/' + published.postId + '/location';
      const expected = { location: { kind: 'circle', center: { latitude, longitude }, radiusM: 30 } };
      assert.deepEqual(await get(a, path), expected);
      record('LOC-01');
      const denied = await request(outsider, 'GET', path, undefined, 404);
      assert.doesNotMatch(JSON.stringify(denied), /latitude|longitude|radiusM/);
      record('LOC-02');
      await admin.query("UPDATE posts SET visibility='hidden' WHERE post_id=$1", [published.postId]);
      assert.deepEqual(await get(a, path), expected);
      await admin.query("UPDATE posts SET visibility='visible' WHERE post_id=$1", [published.postId]);
      record('LOC-03');
    }
    const queued = await admin.query("SELECT 1 FROM post_match_outbox WHERE post_id=$1 AND delivery_status='queued'", [published.postId]);
    assert.equal(queued.rowCount, 1);
  }
  console.log('PASS all publications enqueue matching jobs');

  const lostId = randomUUID(), foundId = randomUUID();
  await admin.query(`INSERT INTO posts(post_id,type,title,description,category_id,area_id,occurred_at,published_at,
    status,visibility,author_display_name,share_url,custody,author_account_id)
    VALUES ($1,'lost','Lost search','Test item','other','vnu-xuan-thuy',now()-interval '15 days',now(),
      'open','visible','Test','https://example.test/lost',NULL,$3),
    ($2,'found','Found item','Test item','other','vnu-xuan-thuy',now(),now(),
      'open','visible','Test','https://example.test/found','heldByFinder',$4)`, [lostId, foundId, a.id, b.id]);
  const lostPath = 'me/posts/' + lostId;
  const notifyMatch = () => worker.query('SELECT public.notify_match_suggestion($1,$2)', [lostId, foundId]);
  const matchingInbox = async user => (await get(user, 'me/notifications?matchSuggestions=true')).items;
  assert.ok(Date.parse((await get(a, lostPath)).lostSearchExpiresAt) < Date.now());
  await notifyMatch();
  assert.deepEqual(await matchingInbox(a), []);
  await request(b, 'PUT', lostPath + '/search-renewal', undefined, 404);
  record('renew-owner');
  const renewed = await request(a, 'PUT', lostPath + '/search-renewal');
  assert.ok(Date.parse(renewed.lostSearchExpiresAt) > Date.now() + 13 * 86_400_000);
  assert.deepEqual(await request(a, 'PUT', lostPath + '/search-renewal'), renewed);
  await notifyMatch();
  await notifyMatch();
  assert.deepEqual((await matchingInbox(a)).map(item => [item.event, item.postId, item.suggestionTitle]),
    [['matchSuggestion', lostId, 'Found item']]);
  assert.deepEqual(await matchingInbox(outsider), []);
  assert.deepEqual(await inbox(a), []);
  record('renew');
  console.log('PASS Lost expiry, renewal, and inbox deduplication and compatibility');
  const first = await match(a, b);
  assert.deepEqual((await inbox(a)).map(n => n.event), ['newClaim']);
  assert.deepEqual((await inbox(b)).map(n => n.event), ['claimDecision']);
  assert.deepEqual(await inbox(outsider), []);
  assert.equal((await admin.query("SELECT 1 FROM pg_namespace WHERE nspname IN ('lf_archive','media_fixture')")).rowCount, 0);
  await agree(outsider, first.chat, 'identify', 404);
  assert.equal((await get(a, 'conversations')).items[0].lastMessage, null);
  const message = await request(b, 'POST', first.chat + '/messages', { text: 'x'.repeat(200) }, 201);
  const latest = (await get(a, 'conversations')).items[0].lastMessage;
  assert.equal(latest.messageId, message.messageId);
  assert.equal(latest.preview, undefined);
  assert.equal((await get(a, 'conversations?preview=true')).items[0].lastMessage.preview.length, 160);
  assert.deepEqual((await get(outsider, 'conversations?preview=true')).items, []);
  assert.equal((await get(b, first.chat)).handoverStage, 'identify');
  assert.equal((await get(a, first.chat)).handoverStage, 'awaitOwner');
  for (const [id,path] of Object.entries({
    listMyPosts: 'me/posts?',
    listMyPostInteractionHistory: 'me/posts/' + first.id + '/interaction-history?',
    listPostClaims: first.post + '/claims?',
    listMyClaims: 'me/claims?role=received&',
    listConversations: 'conversations?',
    listMessages: first.chat + '/messages?',
    listMyNotifications: 'me/notifications?',
  })) {
    const page = await get(a, path + 'limit=50');
    assert.ok(Array.isArray(page.items) && page.items.length <= 50, id);
    await request(a, 'GET', path + 'limit=51', undefined, 400);
    record('limit/' + id);
  }
  record('chat-private');
  record('chat-owner');
  const before = await get(a, first.chat);
  const notifications = await inbox(b);
  await agree(a, first.chat, 'identify', 409);
  await agree(a, first.chat, 'agreeToReturn', 409);
  await agree(b, first.chat, 'confirmReceipt', 409);
  await start(a, first.post, 409);
  assert.deepEqual(await get(a, first.chat), before);
  assert.deepEqual(await inbox(b), notifications);
  assert.equal((await get(a, 'me/posts/' + first.id)).status, 'open');
  record('HANDOVER-01');
  assert.equal((await agree(b, first.chat, 'identify')).handoverStage, 'awaitFinder');
  await agree(b, first.chat, 'identify');
  assert.equal((await get(a, first.chat)).handoverStage, 'agreeToReturn');
  assert.equal((await get(a, 'me/posts/' + first.id)).status, 'open');

  const competing = await approveClaim(a, outsider, first.post, first.questionId);
  await agree(outsider, competing, 'identify');
  assert.equal((await get(a, 'me/posts/' + first.id)).acceptedInteractionId, null);
  const pendingSender = await account();
  const pendingClaim = await submitClaim(pendingSender, first.post, first.questionId);
  assert.equal((await get(a, 'me/posts/' + first.id)).newClaimCount, 1);
  assert.equal((await get(outsider, competing)).mode, 'readWrite');

  const votes = await Promise.all([
    agree(a, first.chat, 'agreeToReturn'), agree(a, first.chat, 'agreeToReturn'),
  ]);
  const rid = votes[0].returnActions.activeReturnRequestId;
  assert.ok(rid && votes.every(v => v.returnActions.activeReturnRequestId === rid && v.handoverStage === 'awaitReceipt'));
  assert.equal((await get(a, 'me/posts/' + first.id)).status, 'pendingReturnConfirmation');
  assert.equal((await get(a, 'me/posts/' + first.id)).newClaimCount, 0);
  await submitClaim(await account(), first.post, first.questionId, 409);
  assert.equal((await get(pendingSender, first.post + '/claims/' + pendingClaim.claimId)).status, 'superseded');
  assert.equal((await get(outsider, competing)).readOnlyReason, 'matchCancelled');
  await agree(a, competing, 'agreeToReturn', 409);
  await request(outsider, 'POST', competing + '/messages', { text: 'too late' }, 409);
  await confirm(outsider, first.post, rid, 404);
  await confirm(a, first.post, rid, 409);
  assert.equal((await get(b, first.chat)).handoverStage, 'confirmReceipt');
  await request(b, 'POST', first.chat + '/messages', { text: 'Ready to collect' }, 201);
  await Promise.all([confirm(b, first.post, rid), agree(b, first.chat, 'confirmReceipt')]);
  await agree(b, first.chat, 'confirmReceipt');
  const finished = await get(a, first.chat);
  assert.ok(finished.handoverCompleted && finished.mode === 'readOnly' && !finished.canCancelMatch);
  assert.equal((await get(a, 'me/posts/' + first.id)).status, 'returned');
  record('handover-end');
  await request(a, 'POST', first.chat + '/messages', { text: 'too late' }, 409);
  const completed = await admin.query("SELECT request_id FROM post_returns WHERE post_id=$1 AND status='confirmed'", [first.id]);
  assert.deepEqual(completed.rows, [{ request_id: rid }]);
  record('HANDOVER-02');
  console.log('PASS three handover steps, concurrent replay, continued intake, cancelled competing matches and read-only completion');

  await admin.query("UPDATE posts SET chat_read_only_since=now()-interval '13 months' WHERE post_id=$1", [first.id]);
  assert.equal((await get(a, 'conversations?preview=true')).items[0].lastMessage, null);
  console.log('PASS opt-in previews, participant isolation and history expiry');

  const second = await match(a, b);
  await agree(b, second.chat, 'identify');
  const r = (await agree(a, second.chat, 'agreeToReturn')).returnActions.activeReturnRequestId;
  assert.equal((await get(a, second.chat)).returnActions.activeReturnRequestId, r);
  await admin.query("UPDATE post_returns SET started_at=now()-interval '49 hours' WHERE request_id=$1", [r]);
  await Promise.all([core.query('SELECT deliver_return_reminders()'), worker.query('SELECT deliver_return_reminders()')]);
  assert.deepEqual((await inbox(b)).filter(n => n.resourceId === r).map(n => n.reminderHours).sort(), [24, 48]);
  await admin.query("UPDATE post_returns SET started_at=now()-interval '73 hours' WHERE request_id=$1", [r]);
  assert.equal((await get(b, second.chat)).handoverStage, 'receiptExpired');
  await agree(b, second.chat, 'confirmReceipt', 409);
  await confirm(b, second.post, r, 409);
  record('deadline');
  await request(a, 'PUT', second.chat + '/match-cancellation', undefined, 409);
  assert.equal((await cancel(a, second.post, r)).status, 'pendingReturnConfirmation');
  assert.equal((await cancel(b, second.post, r)).status, 'open');
  record('cancellation');
  assert.equal((await get(b, second.chat)).handoverStage, 'identify');
  await request(a, 'POST', second.chat + '/messages', { text: 'before cancellation' }, 201);
  const cancelled = await request(b, 'PUT', second.chat + '/match-cancellation');
  const oldChat = (await get(a, 'conversations?preview=true')).items.find(c => c.conversationId === cancelled.conversationId);
  assert.equal(oldChat.lastMessage.preview, undefined);
  assert.equal(cancelled.readOnlyReason, 'matchCancelled');
  record('cancel-match');
  assert.equal((await admin.query('SELECT status FROM posts WHERE post_id=$1', [second.id])).rows[0].status, 'open');
  console.log('PASS reminder deduplication, return expiry, mutual cancellation, reset and match cancellation');
} finally {
  await app.close();
  await Promise.all([admin.end(), core.end(), worker.end()]);
}
