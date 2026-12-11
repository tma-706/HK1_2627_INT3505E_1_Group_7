import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from '../../../integration/fixtures.mjs';
import { client, endpoints } from '../../../performance/core-api/journeys.mjs';

const target = client(endpoints());
const owner = await target.signup();
const partner = await target.signup();
const resetMember = await target.signup();
const ownerSession = await target.login(owner);
const partnerSession = await target.login(partner);
const answer = 'Duong chi xanh trong vi.';
const suffix = randomBytes(3).toString('hex').replace(/\d/g, digit => 'ghijklmnop'[Number(digit)]);

async function prepare(title, requester = partnerSession) {
  const { postId } = await target.publish(ownerSession.accessToken, 'found', { title });
  const path = 'posts/' + encodeURIComponent(postId);
  const token = requester.accessToken;
  const { questions } = await target.api('getClaimQuestions', path + '/claim-questions', 200, { token });
  const { claimId } = await target.api('submitClaim', path + '/claims', 201, {
    token, method: 'POST', body: { answers: questions.map(({ questionId }) => ({ questionId, answer })) },
  });
  return { title, postId, claimId };
}

const rejected = await prepare('Ví thử nghiệm từ chối ' + suffix);
const approved = await prepare('Ví thử nghiệm trao trả ' + suffix);
const claimTitle = 'Vi thu nghiem gui yeu cau ' + suffix;
const { postId: claimPostId } = await target.publish(ownerSession.accessToken, 'found', { title: claimTitle });
const claimQuestions = await target.api('getClaimQuestions', 'posts/' + claimPostId + '/claim-questions', 200, {
  token: partnerSession.accessToken,
});

const reminder = await prepare('Ví thử nghiệm nhắc trao trả ' + suffix);
await target.api('decideClaim', 'posts/' + reminder.postId + '/claims/' + reminder.claimId + '/decisions', 200, {
  token: ownerSession.accessToken, method: 'POST', body: { decision: 'approve' },
});
const { returnRequest } = await target.api('closePost', 'posts/' + reminder.postId + '/closures', 200, {
  token: ownerSession.accessToken, method: 'POST', body: { reason: 'returnedViaApp' },
});
assert.match(returnRequest.requestId, /^[a-f0-9-]{36}$/);
sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '24 hours'
  WHERE request_id = '${returnRequest.requestId}'`);

const chatPartner = await target.signup();
const chatPartnerSession = await target.login(chatPartner);
const chat = await prepare('Ví thử tin nhắn ' + suffix, chatPartnerSession);
const { conversationId: chatId } = await target.api('decideClaim', 'posts/' + chat.postId + '/claims/' + chat.claimId + '/decisions', 200, {
  token: ownerSession.accessToken, method: 'POST', body: { decision: 'approve' },
});
const chatMessage = 'Hen tra do tai thu vien';
await target.api('sendMessage', 'conversations/' + chatId + '/messages', 201, {
  token: ownerSession.accessToken, method: 'POST', body: { text: chatMessage },
});

// Leave a distinctive row on page two without registering 20 additional accounts.
for (const id of [rejected.postId, partnerSession.accountId]) assert.match(id, /^[a-f0-9-]{36}$/);
sql(`WITH historical_claims AS (
  INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
    sender_account_id, status, author_readable)
  SELECT 'claim', gen_random_uuid()::text, '${rejected.postId}', 'found', '${partnerSession.accountId}',
    CASE WHEN n = 20 THEN 'withdrawn' ELSE 'rejected' END, true
  FROM generate_series(1, 20) AS n RETURNING interaction_id, post_id, status
)
INSERT INTO public.claim_submissions (claim_id, post_id, created_at)
SELECT interaction_id, post_id, clock_timestamp() - CASE WHEN status = 'withdrawn'
  THEN interval '2 days' ELSE interval '1 day' END FROM historical_claims`);

const claimNotice = await prepare('Ví thử thông báo ' + suffix);
const secondNoticeAnswer = 'Khoa keo mau vang.';
const noticePath = 'posts/' + claimNotice.postId;
const noticeQuestions = await target.api('getClaimQuestions', noticePath + '/claim-questions', 200, { token: chatPartnerSession.accessToken });
await delay(1100);
const secondNotice = await target.api('submitClaim', noticePath + '/claims', 201, {
  token: chatPartnerSession.accessToken, method: 'POST',
  body: { answers: noticeQuestions.questions.map(({ questionId }) => ({ questionId, answer: secondNoticeAnswer })) },
});
const noticeIds = [claimNotice.claimId, secondNotice.claimId];
let delivered = false;
for (let attempt = 0; attempt < 30 && !delivered; attempt += 1) {
  const { items } = await target.api('listMyNotifications', 'me/notifications', 200, { token: ownerSession.accessToken });
  delivered = noticeIds.every(id => items.some(item => item.event === 'newClaim' && item.resourceId === id));
  if (!delivered) await delay(500);
}
assert.ok(delivered, 'The Worker did not deliver both claim notifications to the author');

await writeFile(process.argv[2], JSON.stringify({
  owner, partner, resetMember, approved, rejected, answer, claimTitle, claimPostId, searchTerm: 'gui yeu cau ' + suffix,
  claimQuestions: claimQuestions.questions.map(question => question.text),
  lostTitle: 'E2E bao mat ' + suffix, foundTitle: 'E2E bao nhat ' + suffix,
  chatPartner, chatId, chatTitle: chat.title, chatMessage, secondNoticeAnswer, password: 'synthetic-perf-password-01',
}), { mode: 0o600 });
