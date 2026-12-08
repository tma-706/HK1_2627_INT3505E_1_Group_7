import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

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
    assert.ok(listed.ok, 'Mailpit list request failed');
    const { messages } = await listed.json();
    const match = messages.find(message => message.Subject === subjects[purpose]
      && message.To.some(recipient => recipient.Address === email));
    if (match) {
      const opened = await fetch(new URL('/api/v1/message/' + encodeURIComponent(match.ID), mailbox),
        { signal: AbortSignal.timeout(5000) });
      assert.ok(opened.ok, 'Mailpit message request failed');
      const { Text } = await opened.json();
      const token = Text.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
      assert.ok(token, 'Identity email has no token');
      return token;
    }
    await delay(300);
  }
  assert.fail('Mailpit did not receive the ' + purpose + ' email');
}

async function upload(call, media, operationId, token, params, purpose) {
  const contentType = 'image/png';
  const grant = await call(operationId, 201, {
    token, params, headers: { 'Idempotency-Key': randomUUID() },
    body: { contentType, sizeBytes: image.length, sha256: createHash('sha256').update(image).digest('hex'), purpose },
  });
  const url = new URL(grant.uploadUrl);
  assert.equal(url.origin, media.origin, 'Upload grant targets a different origin');
  const form = new FormData();
  for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
  form.append('file', new Blob([image], { type: contentType }), 'contract.png');
  const uploaded = await fetch(url, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.ok(uploaded.ok, 'Direct upload failed with HTTP ' + uploaded.status);
  const objectVersion = uploaded.headers.get('x-amz-version-id') ?? undefined;
  const uploadParams = { uploadId: grant.uploadId };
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

export async function runScenarios(call, { mailbox, media, project }) {
  async function signup() {
    const email = 'contract-' + randomUUID() + '@example.test';
    const receipt = await call('registerAccount', 202, { body: { email, password } });
    await call('getEmailRequestStatus', 200, { params: { requestId: receipt.requestId } });
    const token = await emailToken(mailbox, email, 'verification');
    await call('verifyAccountEmail', 204, { body: { token } });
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
  const pushHeaders = { 'Push-Installation': randomBytes(32).toString('hex') };
  const pushBody = { expoPushToken: 'ExpoPushToken[' + randomUUID() + ']' };
  await call('registerPushDevice', 401, { headers: pushHeaders, body: pushBody });
  await call('registerPushDevice', 400, { token, headers: pushHeaders, body: { expoPushToken: 'invalid' } });
  await call('registerPushDevice', 204, { token, headers: pushHeaders, body: pushBody });
  await call('unlinkPushDevice', 204, { token, headers: pushHeaders });

  const avatarUploadId = await upload(call, media, 'createAuxiliaryUpload', token, {}, 'avatar');
  const profile = await call('updateMyProfile', 200, { token, body: { displayName: 'Tài khoản kiểm thử', avatarUploadId } });
  const avatarId = new URL(profile.avatarUrl).pathname.split('/').at(-1);
  await call('getPublicAvatar', 200, { params: { avatarId } });

  const text = { title: 'Ví thử hợp đồng', description: 'Chiếc ví được tìm thấy gần thư viện.' };
  const draft = await call('createPostDraft', 201, { token, body: {
    ...text, type: 'found', occurredAt: new Date().toISOString(), custody: 'heldByFinder',
    location: { kind: 'point', point: { latitude: 21.037, longitude: 105.782 } },
  } });
  const draftParams = { draftId: draft.draftId };
  await call('getMyPostDraft', 200, { token, params: draftParams });
  await call('getMyPostDraft', 404, { token: memberToken, params: draftParams });
  const photo = await upload(call, media, 'createDraftPhotoUpload', token, draftParams);
  await call('updatePostDraft', 200, { token, params: draftParams, body: { photoUploadIds: [photo] } });
  await call('suggestVerificationQuestions', 200, { token, params: draftParams });
  await call('setDraftVerificationQuestions', 200, { token, params: draftParams, body: { questions: [question] } });
  const review = await call('createDraftTextRedactionReview', 201, { token, params: draftParams, body: text });
  const reviewParams = { ...draftParams, reviewId: review.reviewId };
  await call('getDraftTextRedactionReview', 200, { token, params: reviewParams });
  await call('getDraftOriginalText', 200, { token, params: reviewParams });
  const manual = await call('setDraftManualRedaction', 200, {
    token, params: reviewParams, body: { titlePreview: text.title, descriptionPreview: text.description },
  });
  const post = await call('publishPostDraft', 201, { token, params: draftParams, body: { textReviewId: manual.reviewId } });
  const params = { postId: post.postId };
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
  await call('replacePostVerificationQuestions', 200, { token, params, body: { questions: [question] } });
  const { questions } = await call('getClaimQuestions', 200, { token: memberToken, params });
  const claim = await call('submitClaim', 201, {
    token: memberToken, params, body: { answers: [{ questionId: questions[0].questionId, answer: 'Cạnh đường chỉ.' }] },
  });
  await call('getClaim', 200, { token: memberToken, params: { ...params, claimId: claim.claimId } });
  await call('listMyPostInteractionHistory', 200, { token, params });

  const claimParams = { ...params, claimId: claim.claimId };
  await call('listPostClaims', 200, { token, params });
  await call('listMyClaims', 200, { token: memberToken, query: { role: 'sent' } });
  const approved = await call('decideClaim', 200, { token, params: claimParams, body: { decision: 'approve' } });
  const chatParams = { conversationId: approved.conversationId };
  await call('listConversations', 200, { token: memberToken });
  const activeChat = await call('getConversation', 200, { token: memberToken, params: chatParams });
  await call('getConversationVerification', 200, { token, params: chatParams });
  const message = await call('sendMessage', 201, { token, params: chatParams, body: { text: 'Hẹn nhận ví.' } });
  const messageParams = { ...chatParams, messageId: message.messageId };
  await call('listMessages', 200, { token: memberToken, params: chatParams });
  await call('getMessage', 200, { token: memberToken, params: messageParams });
  const report = await call('reportMessage', 201, { token: memberToken, params: messageParams, body: { reason: 'spam' } });
  await call('getMyReportReceipt', 200, { token: memberToken, params: { reportId: report.reportId } });
  await call('listMyNotifications', 200, { token: memberToken });
  await call('closePost', 409, { token, params, body: { reason: 'resolvedElsewhere' } });
  const { requestId, startedAt, confirmationDueAt } = activeChat.returnRequest;
  assert.equal(Date.parse(confirmationDueAt) - Date.parse(startedAt), 168 * 3_600_000);
  const returnParams = { ...params, requestId };
  const returnView = await call('getReturnRequest', 200, { token: memberToken, params: returnParams });
  assert.equal(returnView.viewerRole, 'owner');
  const first = await call('confirmPostReturn', 200, { token, params, body: { requestId, expectedEffect: 'invite' } });
  assert.equal(first.confirmationDueAt, confirmationDueAt);
  assert.equal(first.status, 'pending');
  await call('confirmPostReturn', 409, { token: memberToken, params, body: { requestId, expectedEffect: 'invite' } });
  const dispute = await call('reportPost', 201, { token: memberToken, params,
    body: { reason: 'other', returnRequestId: requestId } });
  await call('getMyReportReceipt', 200, { token: memberToken, params: { reportId: dispute.reportId } });
  const returned = await call('confirmPostReturn', 200, { token: memberToken, params, body: { requestId, expectedEffect: 'complete' } });
  assert.equal(returned.status, 'confirmed');
  await call('getPublicPost', 404, { params });
  const readOnly = await call('getConversation', 200, { token: memberToken, params: chatParams });
  assert.equal(readOnly.mode, 'readOnly');

  // A pending Lost response is pre-seeded because submitFinderResponse is not implemented.
  const lostId = randomUUID();
  const responseId = randomUUID();
  for (const { accountId } of [owner, member]) assert.match(accountId, /^[a-f0-9-]{36}$/i);
  execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], {
    input: `BEGIN;
      INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
        occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url)
      VALUES ('${lostId}', 'lost', 'Bài mất tổng hợp', 'Ví bị mất ở thư viện.', 'accessories', 'vnu-xuan-thuy',
        now(), now(), 'open', 'visible', 'Người đăng thử nghiệm', '${owner.accountId}', '/posts/${lostId}');
      INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
        occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url)
      SELECT '${lostId}-regular', type, title, description, category_id, area_id, occurred_at, published_at,
        status, visibility, author_display_name, author_account_id, '/posts/${lostId}-regular'
      FROM public.posts WHERE post_id = '${lostId}';
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
        sender_account_id, status, author_readable)
      VALUES ('response', '${responseId}', '${lostId}', 'lost', '${member.accountId}', 'pending', true);
      INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
      VALUES ('${responseId}', '${lostId}', 'Đã tìm được ví.', now(), now());
      COMMIT;`,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  const responseParams = { postId: lostId, responseId };
  await call('closePost', 200, { token, params: { postId: lostId + '-regular' }, body: { reason: 'postedByMistake' } });
  await call('reopenPost', 200, { token, params: { postId: lostId + '-regular' } });
  await call('getFinderResponse', 200, { token: memberToken, params: responseParams });
  await call('listFinderResponses', 200, { token, params: { postId: lostId } });
  await call('listMyFinderResponses', 200, { token: memberToken });
  const accepted = await call('decideFinderResponse', 200, { token, params: responseParams, body: { decision: 'accept' } });
  const lostChat = await call('getConversation', 200, { token: memberToken, params: { conversationId: accepted.conversationId } });
  assert.equal(lostChat.returnRequest.viewerRole, 'finder');
  const cancelled = await call('setMyReturnCancellation', 200, {
    token: memberToken, params: { postId: lostId, requestId: lostChat.returnRequest.requestId }, body: { agreed: true },
  });
  assert.equal(cancelled.cancelledBy, 'finder');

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
  await login(ownerEmail);
}
