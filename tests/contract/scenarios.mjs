import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fixtureSql } from './response-matrix.mjs';

const password = 'contract-fixture-password-123';
const nextPassword = 'contract-replacement-password-456';
const subjects = {
  verification: 'Xác thực email Campus Lost & Found',
  reset: 'Đặt lại mật khẩu Campus Lost & Found',
};
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGNI75pHU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULACcjPFvOO+DMAAAAAElFTkSuQmCC', 'base64');
const question = 'Góc trong ví có dấu vết riêng ở đâu?';

async function emailToken(mailbox, email, purpose) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const listed = await fetch(new URL('/api/v1/messages?limit=100', mailbox), { signal: AbortSignal.timeout(5000) });
    assert.ok(listed.ok, 'Resend fixture list request failed');
    const { messages } = await listed.json();
    const match = messages.find(message => message.Subject === subjects[purpose]
      && message.To.some(recipient => recipient.Address === email));
    if (match) {
      const opened = await fetch(new URL('/api/v1/message/' + encodeURIComponent(match.ID), mailbox),
        { signal: AbortSignal.timeout(5000) });
      assert.ok(opened.ok, 'Resend fixture message request failed');
      const { Text } = await opened.json();
      const token = Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
      assert.ok(token, 'Identity email has no token');
      return token;
    }
    await delay(300);
  }
  assert.fail('Resend fixture did not receive the ' + purpose + ' email');
}

async function upload(call, media, operationId, token, params, purpose, errorCase) {
  const contentType = 'image/png';
  const options = {
    token, params, headers: { 'Idempotency-Key': randomUUID() },
    body: { contentType, sizeBytes: image.length, sha256: createHash('sha256').update(image).digest('hex'), purpose },
  };
  await errorCase(operationId, 400, { ...options, headers: {} });
  const grant = await call(operationId, 201, options);
  const uploadParams = { uploadId: grant.uploadId };
  await errorCase(operationId, 409, { ...options, body: { ...options.body, sizeBytes: image.length + 1 } });
  await errorCase(operationId, 422, { ...options, body: { ...options.body, sizeBytes: 10_000_001 } });
  if (purpose === 'avatar') {
    await errorCase('updateMyProfile', 409, { token, body: { avatarUploadId: grant.uploadId } });
    await errorCase('confirmUpload', 422, { token, params: uploadParams, body: {} });
  }
  const url = new URL(grant.uploadUrl);
  assert.equal(url.origin, media.origin, 'Upload grant targets a different origin');
  const form = new FormData();
  for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
  form.append('file', new Blob([image], { type: contentType }), 'contract.png');
  const uploaded = await fetch(url, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.ok(uploaded.ok, 'Direct upload failed with HTTP ' + uploaded.status);
  const objectVersion = uploaded.headers.get('x-amz-version-id') ?? undefined;
  await call('confirmUpload', 202, { token, params: uploadParams, body: { objectVersion } });
  await call('confirmUpload', 200, { token, params: uploadParams, body: { objectVersion } });
  for (let attempt = 0; attempt < 50; attempt++) {
    const view = await call('getUploadStatus', 200, { token, params: uploadParams });
    if (view.status === 'ready') return grant.uploadId;
    assert.equal(view.status, 'processing', 'Fixture upload processing failed');
    await delay(300);
  }
  assert.fail('Fixture upload did not become ready');
}

export async function runScenarios(call, { mailbox, media, project, errorCase }) {
  const checkError = errorCase ?? (async () => {});
  async function signup() {
    const email = 'contract-' + randomUUID() + '@example.test';
    const receipt = await call('registerAccount', 202, { body: { email, password } });
    await call('getEmailRequestStatus', 200, { params: { requestId: receipt.requestId } });
    await checkError('getEmailRequestStatus', 404, { params: { requestId: 'invalid-receipt-id' } });
    const token = await emailToken(mailbox, email, 'verification');
    await call('verifyAccountEmail', 204, { body: { token } });
    await checkError('verifyAccountEmail', 410, { body: { token } });
    return email;
  }
  const login = (email, secret = password) => call('createPasswordSession', 200, { body: { email, password: secret } });
  const [ownerEmail, memberEmail] = await Promise.all([signup(), signup()]);
  const [owner, member] = await Promise.all([login(ownerEmail), login(memberEmail)]);
  const token = owner.accessToken;
  const memberToken = member.accessToken;
  await call('requestVerificationEmail', 202, { body: { email: ownerEmail } });
  await call('getCurrentSession', 200, { token });
  await call('getCurrentSession', 401);
  await call('getMyProfile', 200, { token });

  const avatarUploadId = await upload(call, media, 'createAuxiliaryUpload', token, {}, 'avatar', checkError);
  const profile = await call('updateMyProfile', 200, { token, body: { displayName: 'Tài khoản kiểm thử', avatarUploadId } });
  const avatarId = new URL(profile.avatarUrl).pathname.split('/').at(-1);
  await call('getPublicAvatar', 200, { params: { avatarId } });

  const text = { title: 'Ví thử hợp đồng', description: 'Chiếc ví được tìm thấy gần thư viện.' };
  const draftBody = {
    ...text, type: 'found', occurredAt: new Date().toISOString(), custody: 'heldByFinder',
    location: { kind: 'point', point: { latitude: 21.037, longitude: 105.782 } },
  };
  const draft = await call('createPostDraft', 201, { token, body: draftBody });
  await checkError('createPostDraft', 422, { token, body: { ...draftBody, photoUploadIds: [randomUUID()] } });
  const draftParams = { draftId: draft.draftId };
  await call('getMyPostDraft', 200, { token, params: draftParams });
  await call('getMyPostDraft', 404, { token: memberToken, params: draftParams });
  await checkError('updatePostDraft', 422, { token, params: draftParams, body: { photoUploadIds: [randomUUID()] } });
  await checkError('publishPostDraft', 422, { token, params: draftParams, body: { textReviewId: randomUUID() } });
  const photo = await upload(call, media, 'createDraftPhotoUpload', token, draftParams, undefined, checkError);
  await call('updatePostDraft', 200, { token, params: draftParams, body: { photoUploadIds: [photo] } });
  await call('suggestVerificationQuestions', 200, { token, params: draftParams });
  await checkError('setDraftVerificationQuestions', 400, { token, params: draftParams, body: { questions: [] } });
  await call('setDraftVerificationQuestions', 200, { token, params: draftParams, body: { questions: [question] } });
  const review = await call('createDraftTextRedactionReview', 201, { token, params: draftParams, body: text });
  const reviewParams = { ...draftParams, reviewId: review.reviewId };
  await call('getDraftTextRedactionReview', 200, { token, params: reviewParams });
  await call('getDraftOriginalText', 200, { token, params: reviewParams });
  await checkError('setDraftManualRedaction', 422, {
    token, params: reviewParams, body: { titlePreview: 'Liên hệ 0912345678', descriptionPreview: text.description },
  });
  const manual = await call('setDraftManualRedaction', 200, {
    token, params: reviewParams, body: { titlePreview: text.title, descriptionPreview: text.description },
  });
  const post = await call('publishPostDraft', 201, { token, params: draftParams, body: { textReviewId: manual.reviewId } });
  const params = { postId: post.postId };
  await checkError('publishPostDraft', 409, { token, params: draftParams, body: { textReviewId: manual.reviewId } });
  await checkError('updatePostDraft', 409, { token, params: draftParams, body: { title: text.title } });
  await checkError('setDraftVerificationQuestions', 409, { token, params: draftParams, body: { questions: [question] } });
  await checkError('suggestVerificationQuestions', 409, { token, params: draftParams });
  await checkError('createDraftTextRedactionReview', 409, { token, params: draftParams, body: text });
  await checkError('setDraftManualRedaction', 409, {
    token, params: reviewParams, body: { titlePreview: text.title, descriptionPreview: text.description },
  });
  await checkError('confirmUpload', 409, { token, params: { uploadId: photo }, body: {} });
  await checkError('reopenPost', 409, { token, params });
  await call('listPublicPosts', 200, { query: { type: 'found' } });
  await call('listPublicPosts', 400, { query: { limit: '0' } });
  const detail = await call('getPublicPost', 200, { params });
  await call('getPublicPost', 404, { params: { postId: randomUUID() } });
  await call('getPublicPostPhoto', 200, { params: { ...params, imageId: detail.photos[0].imageId } });
  await call('listMyPosts', 200, { token });
  await call('getMyPost', 200, { token, params });
  await call('getMyPostLocation', 200, { token, params });
  await call('getPostVerificationQuestions', 200, { token, params });
  await call('suggestPostVerificationQuestions', 200, { token, params });
  await checkError('replacePostVerificationQuestions', 400, { token, params, body: { questions: [] } });
  await call('replacePostVerificationQuestions', 200, { token, params, body: { questions: [question] } });
  const { questions } = await call('getClaimQuestions', 200, { token: memberToken, params });
  const validClaim = { token: memberToken, params,
    body: { answers: [{ questionId: questions[0].questionId, answer: 'Cạnh đường chỉ.' }] } };
  await checkError('submitClaim', 422, { ...validClaim, body: { answers: [{ questionId: randomUUID(), answer: 'Cạnh đường chỉ.' }] } });
  if (errorCase) {
    for (const id of [post.postId, member.accountId]) assert.match(id, /^[a-f0-9-]{36}$/i);
    const attempts = [randomUUID(), randomUUID(), randomUUID()];
    fixtureSql(project, attempts.map(id => `
      INSERT INTO public.post_interactions
        (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
      VALUES ('claim', '${id}', '${post.postId}', 'found', '${member.accountId}', 'rejected', true);
      INSERT INTO public.claim_submissions (claim_id, post_id, created_at) VALUES ('${id}', '${post.postId}', now());
      INSERT INTO public.post_interaction_events
        (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      VALUES ('${randomUUID()}', 'claim', '${id}', '${post.postId}', 'claimSubmitted', now());
    `).join('\n'));
    try {
      await checkError('submitClaim', 429, validClaim);
    } finally {
      const ids = attempts.map(id => "'"+id+"'").join(', ');
      fixtureSql(project, `
        DELETE FROM public.post_interaction_events WHERE interaction_id IN (${ids});
        DELETE FROM public.claim_submissions WHERE claim_id IN (${ids});
        DELETE FROM public.post_interactions WHERE interaction_id IN (${ids});
      `);
    }
  }
  const claim = await call('submitClaim', 201, validClaim);
  await checkError('submitClaim', 409, validClaim);
  await checkError('getClaimQuestions', 409, { token: memberToken, params });
  await checkError('suggestPostVerificationQuestions', 409, { token, params });
  await checkError('replacePostVerificationQuestions', 409, { token, params, body: { questions: [question] } });
  await call('getClaim', 200, { token: memberToken, params: { ...params, claimId: claim.claimId } });
  await call('listMyPostInteractionHistory', 200, { token, params });

  const claimParams = { ...params, claimId: claim.claimId };
  await call('listPostClaims', 200, { token, params });
  await call('listMyClaims', 200, { token: memberToken, query: { role: 'sent' } });
  const approved = await call('decideClaim', 200, { token, params: claimParams, body: { decision: 'approve' } });
  await checkError('decideClaim', 409, { token, params: claimParams, body: { decision: 'reject' } });
  const chatParams = { conversationId: approved.conversationId };
  await call('listConversations', 200, { token: memberToken });
  await call('getConversation', 200, { token: memberToken, params: chatParams });
  await call('getConversationVerification', 200, { token, params: chatParams });
  const message = await call('sendMessage', 201, { token, params: chatParams, body: { text: 'Hẹn nhận ví.' } });
  const messageParams = { ...chatParams, messageId: message.messageId };
  await call('listMessages', 200, { token: memberToken, params: chatParams });
  await call('getMessage', 200, { token: memberToken, params: messageParams });
  const report = await call('reportMessage', 201, { token: memberToken, params: messageParams, body: { reason: 'spam' } });
  await call('getMyReportReceipt', 200, { token: memberToken, params: { reportId: report.reportId } });
  await call('listMyNotifications', 200, { token: memberToken });
  const started = await call('closePost', 200, { token, params, body: { reason: 'returnedViaApp' } });
  const requestId = started.returnRequest.requestId;
  const returnParams = { ...params, requestId };
  const returnView = await call('getReturnRequest', 200, { token: memberToken, params: returnParams });
  assert.equal(returnView.viewerRole, 'counterpart');
  await call('setMyReturnCancellation', 200, { token, params: returnParams, body: { agreed: true } });
  const dispute = await call('reportPost', 201, { token: memberToken, params,
    body: { reason: 'other', returnRequestId: requestId } });
  await call('getMyReportReceipt', 200, { token: memberToken, params: { reportId: dispute.reportId } });
  const returned = await call('confirmPostReturn', 200, { token: memberToken, params, body: { requestId } });
  assert.equal(returned.status, 'returned');
  await checkError('closePost', 409, { token, params, body: { reason: 'postedByMistake' } });
  await checkError('confirmPostReturn', 409, { token: memberToken, params, body: { requestId } });
  await checkError('setMyReturnCancellation', 409, { token, params: returnParams, body: { agreed: true } });
  await checkError('reportPost', 409, { token: memberToken, params, body: { reason: 'other', returnRequestId: requestId } });
  await checkError('sendMessage', 409, { token, params: chatParams, body: { text: 'Hẹn nhận ví.' } });
  const readOnly = await call('getConversation', 200, { token: memberToken, params: chatParams });
  assert.equal(readOnly.mode, 'readOnly');

  // A pending Lost response is pre-seeded because submitFinderResponse is not implemented.
  const lostId = randomUUID();
  const responseId = randomUUID();
  const cancelPostId = randomUUID();
  const cancelResponseId = randomUUID();
  for (const { accountId } of [owner, member]) assert.match(accountId, /^[a-f0-9-]{36}$/i);
  execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], {
    input: `BEGIN;
      INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
        occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url)
      SELECT id, 'lost', 'Bài mất tổng hợp', 'Ví bị mất ở thư viện.', 'accessories', 'vnu-xuan-thuy',
        now(), now(), 'open', 'visible', 'Người đăng thử nghiệm', '${owner.accountId}', '/posts/' || id
      FROM (VALUES ('${lostId}'), ('${cancelPostId}')) AS fixtures(id);
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
        sender_account_id, status, author_readable)
      VALUES ('response', '${responseId}', '${lostId}', 'lost', '${member.accountId}', 'pending', true),
        ('response', '${cancelResponseId}', '${cancelPostId}', 'lost', '${member.accountId}', 'pending', true);
      INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
      VALUES ('${responseId}', '${lostId}', 'Đã tìm được ví.', now(), now()),
        ('${cancelResponseId}', '${cancelPostId}', 'Đã tìm được ví.', now(), now());
      COMMIT;`,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  const responseParams = { postId: lostId, responseId };
  await call('closePost', 200, { token, params: { postId: lostId }, body: { reason: 'postedByMistake' } });
  await call('reopenPost', 200, { token, params: { postId: lostId } });
  await call('getFinderResponse', 200, { token: memberToken, params: responseParams });
  const accepted = await call('decideFinderResponse', 200, { token, params: responseParams, body: { decision: 'accept' } });
  await checkError('decideFinderResponse', 409, { token, params: responseParams, body: { decision: 'decline' } });
  const acceptedChat = { conversationId: accepted.conversationId };
  const first = await call('agreeConversationHandover', 200, { token: memberToken, params: acceptedChat });
  assert.equal(first.myHandoverAgreement, true);
  const other = await call('getConversation', 200, { token, params: acceptedChat });
  assert.equal(other.awaitingMyHandoverAgreement, true);
  const done = await call('agreeConversationHandover', 200, { token, params: acceptedChat });
  assert.equal(done.handoverCompleted, true);
  assert.equal(done.mode, 'readWrite');
  await call('sendMessage', 201, { token: memberToken, params: acceptedChat, body: { text: 'Cảm ơn bạn!' } });

  const declineMatch = await call('decideFinderResponse', 200, {
    token, params: { postId: cancelPostId, responseId: cancelResponseId }, body: { decision: 'accept' },
  });
  const cancelled = await call('cancelConversationMatch', 200, {
    token: memberToken, params: { conversationId: declineMatch.conversationId },
  });
  assert.equal(cancelled.readOnlyReason, 'matchCancelled');

  await call('listAdminAccounts', 403, { token: memberToken });
  assert.match(member.accountId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], {
    input: `BEGIN;
      UPDATE public.identity_accounts SET role = 'admin' WHERE account_id = '${member.accountId}';
      INSERT INTO public.account_lookup_permissions VALUES ('${member.accountId}');
      INSERT INTO public.return_review_readers VALUES ('${member.accountId}');
      COMMIT;`,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  await call('listAdminAccounts', 200, { token: memberToken, query: { q: ownerEmail } });
  const reviews = await call('listPendingReturnReviews', 200, { token: memberToken });
  assert.ok(reviews.items.some(item => item.requestId === requestId));

  await call('changeMyPassword', 204, { token, body: { currentPassword: password, newPassword: nextPassword } });
  await call('revokeCurrentSession', 204, { token });
  await call('getCurrentSession', 401, { token });
  const reset = await call('requestPasswordReset', 202, { body: { email: ownerEmail } });
  await call('getEmailRequestStatus', 200, { params: { requestId: reset.requestId } });
  const resetToken = await emailToken(mailbox, ownerEmail, 'reset');
  await call('resetPassword', 204, { body: { token: resetToken, newPassword: password } });
  await checkError('resetPassword', 410, { body: { token: resetToken, newPassword: password } });
  const activeOwner = await login(ownerEmail);
  return { activeOwner, ownerEmail, password, previousOwnerToken: token };
}
