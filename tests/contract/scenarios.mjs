import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { extendResponseCoverage, dependencyResponseCoverage } from './response-scenarios.mjs';
const password = 'Contract-fixture-password-2026!';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGNI75pHU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULACcjPFvOO+DMAAAAAElFTkSuQmCC', 'base64');
const point = { latitude: 21.039977763283204, longitude: 105.78230464385462 };
export async function runScenarios({ call, group, fixture, sql, inspect, context, operations, fixtures }) {
    let owner, member, stranger, main, category, semanticLost, documentLost;
    const extraFound = [];
    async function poll(action, predicate, label, attempts = 65) { for (let i = 0; i < attempts; i++) {
        const x = await action();
        if (predicate(x))
            return x;
        await delay(500);
    } throw Error('Timed out: ' + label); }
    function job(id) {
        assert.match(id, /^[a-f0-9-]{36}$/i);
        return inspect(`SELECT row_to_json(j) FROM (SELECT delivery_status,attempts FROM public.post_match_outbox WHERE post_id='${id}' ORDER BY revision DESC LIMIT 1) j`);
    }
    async function code(email, subject) { return poll(async () => { const r = await fixture('/messages'); return [...r.messages].reverse().find(x => x.to.includes(email) && x.subject.includes(subject))?.text.match(/\b(\d{6})\b/)?.[1]; }, Boolean, 'email code'); }
    async function account() {
        const email = 'contract-' + randomUUID() + '@example.test';
        const receipt = await call('registerAccount', 202, { body: { email, password } });
        await call('getEmailRequestStatus', 200, { params: { requestId: receipt.requestId } });
        await call('verifyAccountEmail', 204, { body: { email, code: await code(email, 'Xác thực') } });
        const session = await call('createPasswordSession', 200, { body: { email, password } });
        return { email, ...session, token: session.accessToken };
    }
    async function upload(token, draftId) {
        const id = draftId ? 'createDraftPhotoUpload' : 'createAuxiliaryUpload';
        const grant = await call(id, 201, { token, ...(draftId && { params: { draftId } }), headers: { 'Idempotency-Key': randomUUID() },
            body: { contentType: 'image/png', sizeBytes: image.length, sha256: createHash('sha256').update(image).digest('hex'), ...(!draftId && { purpose: 'avatar' }) } });
        assert.equal(new URL(grant.uploadUrl).origin, context.media);
        const form = new FormData();
        for (const [k, v] of Object.entries(grant.formFields))
            form.append(k, v);
        form.append('file', new Blob([image], { type: 'image/png' }), 'fixture.png');
        const res = await fetch(grant.uploadUrl, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(15000) });
        assert.ok(res.ok, 'Object store upload failed: ' + res.status);
        await call('confirmUpload', 202, { token, params: { uploadId: grant.uploadId }, body: { objectVersion: res.headers.get('x-amz-version-id') ?? undefined } });
        await poll(() => call('getUploadStatus', 200, { token, params: { uploadId: grant.uploadId } }), p => p.status === 'ready', 'image processing');
        await call('confirmUpload', 200, { token, params: { uploadId: grant.uploadId }, body: {} });
        return grant.uploadId;
    }
    async function draft(type, categoryId, details = {}) {
        const body = { type, title: type === 'found' ? 'Nhặt được ví vải màu xanh' : 'Tìm ví vải màu xanh', description: 'Ví vải xanh có ngăn nhỏ và khóa kéo bạc.',
            categoryId, documentDetails: details, occurredAt: new Date().toISOString(), location: type === 'lost' ? { kind: 'circle', center: point, radiusM: 100 } : { kind: 'point', point },
            ...(type === 'found' && { custody: 'heldByFinder', publicLocationLabel: 'Thư viện', privateNote: 'contract-private-note' }) };
        const d = await call('createPostDraft', 201, { token: owner.token, body });
        return { d, body, params: { draftId: d.draftId } };
    }
    async function review(x) {
        await call('setDraftVerificationQuestions', 200, { token: owner.token, params: x.params, body: { questions: ['Dấu riêng bên trong món đồ ở đâu?'] } });
        const text = { title: x.body.title, description: x.body.description };
        const r = await call('createDraftTextRedactionReview', 201, { token: owner.token, params: x.params, body: text });
        const params = { ...x.params, reviewId: r.reviewId };
        await call('getDraftTextRedactionReview', 200, { token: owner.token, params });
        await call('getDraftOriginalText', 200, { token: owner.token, params });
        const manual = await call('setDraftManualRedaction', 200, { token: owner.token, params, body: { titlePreview: text.title, descriptionPreview: text.description, publicLocationLabelPreview: 'Thư viện' } });
        return manual.reviewId;
    }
    async function found(categoryId = 'wallet', document = false, photos = 1) {
        const x = await draft('found', categoryId);
        const ids = [];
        for (let i = 0; i < photos; i++)
            ids.push(await upload(owner.token, x.d.draftId));
        await call('updatePostDraft', 200, { token: owner.token, params: x.params, body: { photoUploadIds: ids } });
        if (document)
            for (const uploadId of ids) {
                const p = { uploadId };
                await call('createDocumentRedactionJob', 202, { token: owner.token, params: p, body: {} });
                await call('getUploadStatus', 404, { token: stranger.token, params: p });
                const ready = await poll(() => call('getUploadStatus', 200, { token: owner.token, params: p }), v => v.documentProcessing?.status === 'needsReview', 'OCR job');
                assert.ok(ready.documentProcessing.previewUrl);
                assert.ok(!JSON.stringify(ready).includes('010203040506'));
                const pendingReview = await review(x);
                await call('publishPostDraft', 422, { token: owner.token, params: x.params, body: { textReviewId: pendingReview } });
                await call('approveDocumentRedaction', 409, { token: owner.token, params: p, body: { jobId: randomUUID() } });
                await call('approveDocumentRedaction', 404, { token: stranger.token, params: p, body: { jobId: ready.documentProcessing.jobId } });
                await call('approveDocumentRedaction', 200, { token: owner.token, params: p, body: { jobId: ready.documentProcessing.jobId } });
            }
        const reviewId = await review(x);
        const post = await call('publishPostDraft', 201, { token: owner.token, params: x.params, body: { textReviewId: reviewId } });
        return { post, params: { postId: post.postId }, ...x, ids };
    }
    async function lost(categoryId = 'wallet', details = {}, author = owner) {
        if (author === owner) {
            const x = await draft('lost', categoryId, details);
            return call('publishPostDraft', 201, { token: owner.token, params: x.params, body: {} });
        }
        const d = await call('createPostDraft', 201, { token: author.token, body: { type: 'lost', title: 'Tìm ví vải màu xanh', description: 'Ví vải xanh có ngăn nhỏ và khóa kéo bạc.',
                categoryId, documentDetails: details, occurredAt: new Date().toISOString(), location: { kind: 'circle', center: point, radiusM: 100 } } });
        return call('publishPostDraft', 201, { token: author.token, params: { draftId: d.draftId }, body: {} });
    }
    async function pair(f) {
        const params = { postId: f.post.postId };
        const questions = await call('getClaimQuestions', 200, { token: member.token, params });
        const claim = await call('submitClaim', 201, { token: member.token, params, body: { answers: questions.questions.map(q => ({ questionId: q.questionId, answer: 'Có dấu riêng màu xanh.' })) } });
        const notice = await call('listMyNotifications', 200, { token: owner.token });
        assert.ok(notice.items.some(n => n.event === 'newClaim' && n.resourceId === claim.claimId), 'Finder must receive the claim notification');
        const cp = { ...params, claimId: claim.claimId };
        await call('getClaim', 200, { token: member.token, params: cp });
        const approved = await call('decideClaim', 200, { token: owner.token, params: cp, body: { decision: 'approve' } });
        return { params, cp, chat: { conversationId: approved.conversationId ?? claim.conversationId }, claim };
    }
    await group('Identity / OTP, sessions and profiles', async () => {
        owner = await account();
        member = await account();
        stranger = await account();
        await call('requestVerificationEmail', 202, { body: { email: owner.email } });
        await call('getCurrentSession', 200, { token: owner.token });
        await call('getCurrentSession', 401);
        await call('getMyProfile', 200, { token: owner.token });
        const avatar = await upload(owner.token);
        const p = await call('updateMyProfile', 200, { token: owner.token, body: { displayName: 'Contract tester', avatarUploadId: avatar } });
        assert.ok(p.avatarUrl);
        const avatarId = new URL(p.avatarUrl).pathname.split('/').at(-1);
        await call('getPublicAvatar', 200, { params: { avatarId } });
        const cats = await call('listItemCategories', 200);
        category = cats.items.find(c => c.strategy === 'document_fuzzy').id;
        assert.ok(cats.items.some(c => c.strategy === 'semantic' && c.matchingEnabled));
    });
    await group('Google / real JWT verification with fixture certificate issuer', async () => {
        const c = await call('createGoogleChallenge', 200, { body: {} });
        const jwt = await fixture('/google/token', { nonce: c.nonce });
        const confirmation = await call('continueWithGoogle', 200, { body: { challenge: c.challenge, idToken: jwt.token } });
        assert.equal(confirmation.status, 'confirmationRequired');
        const session = await call('registerGoogleAccount', 201, { body: { confirmation: confirmation.confirmation } });
        assert.ok(session.accessToken);
        await call('registerGoogleAccount', 400, { body: { confirmation: confirmation.confirmation } });
        const again = await call('createGoogleChallenge', 200, { body: {} });
        const token = await fixture('/google/token', { nonce: again.nonce });
        const signed = await call('continueWithGoogle', 200, { body: { challenge: again.challenge, idToken: token.token } });
        assert.equal(signed.status, 'signedIn');
        const wrong = await call('createGoogleChallenge', 200, { body: {} });
        const invalid = await fixture('/google/token', { nonce: wrong.nonce, audience: 'wrong-audience' });
        await call('continueWithGoogle', 401, { body: { challenge: wrong.challenge, idToken: invalid.token } });
    });
    await group('Found / draft, image, text review, publication and privacy', async () => {
        main = await found();
        const p = { postId: main.post.postId };
        await call('getMyPostDraft', 200, { token: owner.token, params: main.params });
        await call('getMyPostDraft', 404, { token: stranger.token, params: main.params });
        await call('listPublicPosts', 200, { query: { type: 'found' } });
        const publicPost = await call('getPublicPost', 200, { params: p });
        assert.ok(!JSON.stringify(publicPost).includes('contract-private-note'));
        assert.ok(!('documentDetails' in publicPost));
        await call('getPublicPostPhoto', 200, { params: { ...p, imageId: publicPost.photos[0].imageId } });
        await call('listMyPosts', 200, { token: owner.token });
        await call('getMyPost', 200, { token: owner.token, params: p });
        await call('getMyPostLocation', 200, { token: owner.token, params: p });
        await call('getMyPost', 404, { token: stranger.token, params: p });
        await call('getPostVerificationQuestions', 200, { token: owner.token, params: p });
        await call('replacePostVerificationQuestions', 200, { token: owner.token, params: p, body: { questions: ['Dấu riêng bên trong món đồ ở đâu?'] } });
        await call('updatePostDraft', 409, { token: owner.token, params: main.params, body: { title: 'Đổi bài đã đăng' } });
    });
    await group('Claim / authorization, chat and cancellation idempotency', async () => {
        const x = await pair(main);
        main.pair = x;
        await call('listPostClaims', 200, { token: owner.token, params: x.params });
        await call('listMyClaims', 200, { token: member.token, query: { role: 'sent' } });
        await call('listMyPostInteractionHistory', 200, { token: owner.token, params: x.params });
        await call('listConversations', 200, { token: member.token });
        await call('getConversation', 200, { token: member.token, params: x.chat });
        await call('getConversation', 404, { token: stranger.token, params: x.chat });
        await call('getConversationVerification', 200, { token: owner.token, params: x.chat });
        await call('getInteractionItem', 200, { token: member.token, params: x.params });
        const message = await call('sendMessage', 201, { token: owner.token, params: x.chat, body: { text: 'Hẹn trao trả tại thư viện.' } });
        await call('listMessages', 200, { token: member.token, params: x.chat });
        await call('getMessage', 200, { token: member.token, params: { ...x.chat, messageId: message.messageId } });
        await call('listMyNotifications', 200, { token: member.token });
        const cancelled = await call('cancelConversationMatch', 200, { token: owner.token, params: x.chat });
        assert.equal(cancelled.mode, 'readOnly');
        await call('cancelConversationMatch', 200, { token: owner.token, params: x.chat });
        await call('sendMessage', 409, { token: owner.token, params: x.chat, body: { text: 'Không gửi sau khi hủy.' } });
    });
    await group('Handover / identify, finder agreement and owner receipt confirmation', async () => {
        const f = await found();
        const x = await pair(f);
        await call('agreeConversationHandover', 200, { token: member.token, params: x.chat, body: { step: 'identify' } });
        assert.equal((await call('getMyPost', 200, { token: owner.token, params: x.params })).status, 'open');
        const agreed = await call('agreeConversationHandover', 200, { token: owner.token, params: x.chat, body: { step: 'agreeToReturn' } });
        assert.ok(agreed.returnActions.activeReturnRequestId);
        assert.equal((await call('getMyPost', 200, { token: owner.token, params: x.params })).status, 'pendingReturnConfirmation');
        const done = await call('agreeConversationHandover', 200, { token: member.token, params: x.chat, body: { step: 'confirmReceipt' } });
        assert.equal(done.handoverCompleted, true);
        await call('agreeConversationHandover', 200, { token: member.token, params: x.chat, body: { step: 'confirmReceipt' } });
        assert.equal((await call('getMyPost', 200, { token: owner.token, params: x.params })).status, 'returned');
        await call('cancelConversationMatch', 409, { token: owner.token, params: x.chat });
    });
    await group('Post lifecycle / private Lost image, renewal, close and legacy return endpoints', async () => {
        const d = await draft('lost', 'wallet');
        const imageId = await upload(owner.token, d.d.draftId);
        await call('updatePostDraft', 200, { token: owner.token, params: d.params, body: { photoUploadIds: [imageId] } });
        const l = await call('publishPostDraft', 201, { token: owner.token, params: d.params, body: {} });
        const lp = { postId: l.postId };
        await call('getMyPostPhoto', 200, { token: owner.token, params: { ...lp, imageId } });
        await call('getMyPostPhoto', 404, { token: stranger.token, params: { ...lp, imageId } });
        const renewed = await call('renewLostSearch', 200, { token: owner.token, params: lp });
        assert.deepEqual(await call('renewLostSearch', 200, { token: owner.token, params: lp }), renewed);
        await call('renewLostSearch', 404, { token: stranger.token, params: lp });
        await call('closePost', 200, { token: owner.token, params: lp, body: { reason: 'postedByMistake' } });
        await call('renewLostSearch', 409, { token: owner.token, params: lp });
        await call('reopenPost', 200, { token: owner.token, params: lp });
        const x = await pair(await found());
        await call('closePost', 409, { token: owner.token, params: x.params, body: { reason: 'returnedViaApp' } });
        await call('agreeConversationHandover', 200, { token: member.token, params: x.chat, body: { step: 'identify' } });
        const waiting = await call('agreeConversationHandover', 200, { token: owner.token, params: x.chat, body: { step: 'agreeToReturn' } });
        const rp = { ...x.params, requestId: waiting.returnActions.activeReturnRequestId };
        assert.ok(rp.requestId);
        await call('getReturnRequest', 200, { token: member.token, params: rp });
        await call('setMyReturnCancellation', 200, { token: owner.token, params: rp, body: { agreed: true } });
        await call('confirmPostReturn', 200, { token: member.token, params: x.params, body: { requestId: rp.requestId } });
    });
    await group('SigLIP2 / background results, thresholds, top five and dismissed posts', async () => {
        for (let i = 0; i < 5; i++) extraFound.push((await found()).post.postId);
        const selfLost = await lost();
        await poll(async () => job(selfLost.postId), j => j?.delivery_status === 'completed', 'own-author job');
        const empty = await call('listMatchSuggestions', 200, { token: owner.token, params: { postId: selfLost.postId } });
        assert.deepEqual(empty.items, [], 'Own Found posts must not be matching candidates');
        semanticLost = await lost('wallet', {}, member);
        const p = { postId: semanticLost.postId };
        await poll(async () => job(semanticLost.postId), j => j?.delivery_status === 'completed', 'semantic job');
        const result = await call('listMatchSuggestions', 200, { token: member.token, params: p });
        assert.equal(result.strategy, 'semantic');
        assert.equal(result.items.length, 5);
        const dismissed = result.items[0].postId;
        await call('dismissFoundPost', 204, { token: member.token, params: { postId: dismissed } });
        await call('dismissFoundPost', 204, { token: member.token, params: { postId: dismissed } });
        const after = await call('listMatchSuggestions', 200, { token: member.token, params: p });
        assert.ok(after.items.every(x => x.postId !== dismissed));
        const feed = await call('listPublicPosts', 200, { token: member.token, query: { limit: 50 } });
        assert.ok(feed.items.every(x => x.postId !== dismissed));
        await call('restoreFoundPost', 204, { token: member.token, params: { postId: dismissed } });
        await fixture('/control', { semantic: 'low' });
        try {
            const lowLost = await lost('wallet', {}, member);
            await poll(async () => job(lowLost.postId), j => j?.delivery_status === 'completed', 'low-score job');
            const low = await call('listMatchSuggestions', 200, { token: member.token, params: { postId: lowLost.postId } });
            assert.deepEqual(low.items, []);
            await call('closePost', 200, { token: member.token, params: { postId: lowLost.postId }, body: { reason: 'noLongerNeeded' } });
        } finally { await fixture('/control', { semantic: 'ok' }); }
        await call('listMatchSuggestions', 404, { token: stranger.token, params: p });
        await call('getPublicPost', 404, { params: p });
    });
    await group('SigLIP2 / upstream errors retry in the background without invented suggestions', async () => {
        try {
            for (const mode of ['unavailable', 'malformed', 'unknown-id', 'duplicate', 'invalid-score', 'timeout']) {
                await fixture('/control', { semantic: mode });
                const l = await lost('wallet', {}, member);
                await poll(async () => job(l.postId), j => j?.attempts >= 1 && ['queued', 'failed'].includes(j.delivery_status), 'upstream ' + mode + ' retry', 130);
                const view = await call('listMatchSuggestions', 200, { token: member.token, params: { postId: l.postId } });
                assert.equal(view.state, 'ready');
                assert.deepEqual(view.items, [], 'Failed inference must not produce a suggestion');
                const spy = await fixture('/spy');
                assert.ok(spy.semantic.some(request => request.mode === mode), 'The failing provider must actually be called');
                await call('closePost', 200, { token: member.token, params: { postId: l.postId }, body: { reason: 'noLongerNeeded' } });
            }
        } finally { await fixture('/control', { semantic: 'ok' }); }
    });
    await group('OCR / review approval, multi-image publication and fuzzy matching', async () => {
        await fixture('/control', { ocr: 'ok', documents: 2 });
        documentLost = await lost(category, { holderName: 'Contract Person', classCode: 'IT2' }, member);
        const f = await found(category, true, 2);
        const view = await poll(() => call('listMatchSuggestions', 200, { token: member.token, params: { postId: documentLost.postId } }), r => r.state === 'ready' && r.items.some(x => x.postId === f.post.postId), 'document matching');
        assert.equal(view.strategy, 'document_fuzzy');
        assert.ok(!JSON.stringify(view).includes('010203040506'));
        const spy = await fixture('/spy');
        assert.ok(spy.profiles.some(r => r.documents?.length === 4), 'Two images with two cards must retain four OCR regions');
        await call('closePost', 200, { token: owner.token, params: { postId: f.post.postId }, body: { reason: 'postedByMistake' } });
        await fixture('/control', { documents: 1 });
    });
    await group('OCR / missing Found profile is empty matching, not a zero-score match', async () => {
        await fixture('/control', { profiles: 'missing-found' });
        try {
            const f = await found(category, true);
            await poll(async () => job(f.post.postId), j => j?.delivery_status === 'completed', 'insufficient Found job');
            const profile = inspect(`SELECT row_to_json(p) FROM (SELECT state,jsonb_array_length(profiles_private) AS count FROM public.document_post_profiles WHERE post_id='${f.post.postId}') p`);
            assert.deepEqual(profile, { state: 'insufficientData', count: 0 });
            const l = await lost(category, { holderName: 'Contract Person' }, member);
            const view = await poll(() => call('listMatchSuggestions', 200, { token: member.token, params: { postId: l.postId } }), r => r.state === 'ready', 'valid Lost profile');
            assert.deepEqual(view.items, []);
            const spy = await fixture('/spy');
            assert.ok(spy.profiles.some(p => p.documents?.length && p.mode === 'missing-found'), 'OCR must reach profile creation');
            // Core may omit an unusable profile before batching the provider call.
            // Assert the public behavior and persisted state, not that optimization.
            assert.deepEqual(inspect(`SELECT row_to_json(p) FROM (SELECT state,jsonb_array_length(profiles_private) AS count FROM public.document_post_profiles WHERE post_id='${f.post.postId}') p`), profile);
            await call('closePost', 200, { token: owner.token, params: { postId: f.post.postId }, body: { reason: 'postedByMistake' } });
        } finally { await fixture('/control', { profiles: 'ok' }); }
    });
    await group('OCR / publication blocked until explicit approval', async () => {
        await fixture('/control', { ocr: 'blocked' });
        const x = await draft('found', category);
        const id = await upload(owner.token, x.d.draftId);
        await call('updatePostDraft', 200, { token: owner.token, params: x.params, body: { photoUploadIds: [id] } });
        const p = { uploadId: id };
        await call('createDocumentRedactionJob', 202, { token: owner.token, params: p, body: {} });
        const blocked = await poll(() => call('getUploadStatus', 200, { token: owner.token, params: p }), r => r.documentProcessing?.status === 'blocked', 'blocked OCR');
        await call('approveDocumentRedaction', 409, { token: owner.token, params: p, body: { jobId: blocked.documentProcessing.jobId } });
        const r = await review(x);
        await call('publishPostDraft', 422, { token: owner.token, params: x.params, body: { textReviewId: r } });
        await fixture('/control', { ocr: 'ok' });
    });
    await group('OCR / upstream failure, bounded retries and explicit retry recovery', async () => {
        await fixture('/control', { ocr: 'unavailable' });
        const x = await draft('found', category);
        const uploadId = await upload(owner.token, x.d.draftId);
        await call('updatePostDraft', 200, { token: owner.token, params: x.params, body: { photoUploadIds: [uploadId] } });
        const p = { uploadId };
        const job = await call('createDocumentRedactionJob', 202, { token: owner.token, params: p, body: {} });
        try {
            await poll(() => call('getUploadStatus', 200, { token: owner.token, params: p }), v => v.documentProcessing?.status === 'failed', 'bounded OCR retries', 90);
        }
        finally {
            await fixture('/control', { ocr: 'ok' });
        }
        const retry = await call('createDocumentRedactionJob', 202, { token: owner.token, params: p, body: {} });
        assert.equal(retry.jobId, job.jobId);
        await poll(() => call('getUploadStatus', 200, { token: owner.token, params: p }), v => v.documentProcessing?.status === 'needsReview', 'OCR recovery');
    });
    await group('HTTP errors / unauthenticated, invalid JSON and missing resources', async () => {
        const snapshot = [...fixtures];
        for (const [id, opts] of snapshot)
            await group('HTTP error contract / ' + id, async () => {
                const e = operations.get(id), security = e.operation.security ?? [{ CoreSession: [] }], secured = security.length > 0 && security.every(s => Object.keys(s).length);
                if (secured && e.operation.responses['401'])
                    await call(id, 401, { ...opts, token: undefined });
                if (e.operation.responses['400'] && e.method !== 'GET')
                    await call(id, 400, { ...opts, malformed: true });
                if (e.operation.responses['404'] && Object.keys(opts.params ?? {}).length) {
                    const params = Object.fromEntries(Object.keys(opts.params).map(k => [k, randomUUID()]));
                    await call(id, 404, { ...opts, params });
                }
            });
    });
    await group('Validation / invalid fields, private document details and login rate limit', async () => {
        await call('createPostDraft', 400, { token: owner.token, body: { type: 'lost', description: 'Missing title', occurredAt: new Date().toISOString() } });
        await call('createPostDraft', 400, { token: owner.token, body: { type: 'lost', title: 'Thẻ', description: 'Thẻ thử', categoryId: category,
                documentDetails: { birthYear: 'not-a-year' }, occurredAt: new Date().toISOString() } });
        await call('verifyAccountEmail', 400, { body: { email: owner.email, code: '12' } });
        const email = 'rate-' + randomUUID() + '@example.test';
        for (let i = 0; i < 4; i++)
            await call('createPasswordSession', 401, { body: { email, password } });
        await call('createPasswordSession', 429, { body: { email, password } });
    });
    await group('Authorization / moderated account denied with documented response', async () => {
        assert.match(stranger.accountId, /^[a-f0-9-]{36}$/i);
        sql(`UPDATE public.identity_accounts SET moderation_until=now()+interval '1 hour' WHERE account_id='${stranger.accountId}'`);
        try {
            await call('getCurrentSession', 403, { token: stranger.token });
        }
        finally {
            sql(`UPDATE public.identity_accounts SET moderation_until=NULL WHERE account_id='${stranger.accountId}'`);
        }
    });
    await extendResponseCoverage({call,group,fixture,sql,inspect,context,operations,fixtures,owner,member,stranger,main,category,draft,found,lost,pair,review,upload,code,password});
    await group('Identity / password change, reset grant and revoked sessions', async () => {
        await call('changeMyPassword', 204, { token: stranger.token, body: { currentPassword: password, newPassword: password + 'next' } });
        await call('revokeCurrentSession', 204, { token: stranger.token });
        await call('getCurrentSession', 401, { token: stranger.token });
        await call('requestPasswordReset', 202, { body: { email: member.email } });
        const grant = await call('confirmPasswordReset', 200, { body: { email: member.email, code: await code(member.email, 'Đặt lại') } });
        await call('resetPassword', 204, { body: { token: grant.token, newPassword: password + 'reset' } });
        await call('getCurrentSession', 401, { token: member.token });
        await call('resetPassword', 410, { body: { token: grant.token, newPassword: password + 'reset' } });
    });
    await dependencyResponseCoverage({call,group,fixtures,operations,context,owner});
}
