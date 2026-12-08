import { randomUUID } from 'node:crypto';
import { fixturePasswordHash, sql } from '../fixtures.mjs';
import { bodyCheck, eq, get, problem, read, same, save, write } from '../postman.mjs';
import { login } from './identity-requests.mjs';

export const question = 'Bên trong ví có dấu hiệu gì?';
export const answerText = 'Có đường chỉ xanh ở mặt trong.';
export const claimPost = key => 'posts/{{' + key + 'Post}}';
export const claimPath = (key, claim) => claimPost(key) + '/claims/{{' + claim + '}}';
export const claimAnswers = key => ({ answers: [{ questionId: '{{' + key + 'Question}}', answer: answerText }] });
export const claimActors = [
  login('Tác giả đăng nhập', 'emailA', 'owner'),
  login('Người nhận thứ nhất đăng nhập', 'emailB', 'first'),
  login('Người nhận thứ hai đăng nhập', 'emailC', 'second'),
  login('Người ngoài đăng nhập', 'emailOutsider', 'outsider'),
];

export function submitClaim(key, token, result) {
  return [
    read('Đọc câu hỏi hiện hành', claimPost(key) + '/claim-questions', 200, token,
      bodyCheck(same('body.questions[0].questionId', key + 'Question'))),
    write('Gửi yêu cầu nhận đồ', 'POST', claimPost(key) + '/claims', 201, claimAnswers(key), token,
      bodyCheck(eq('body.status', 'pending'), eq('body.conversationId', null),
        same('body.answers[0].questionId', key + 'Question'), eq('body.answers[0].answer', answerText),
        'pm.expect(pm.response.headers.get("Location")).to.eql(pm.variables.replaceIn("/api/v1/' +
          claimPost(key) + '/claims/") + body.claimId);', save(result, 'body.claimId'))),
  ];
}

export function decideClaim(key, claim, decision, status = 200, token = 'owner', test) {
  return write('Quyết định yêu cầu nhận đồ', 'POST', claimPath(key, claim) + '/decisions', status, { decision }, token,
    test ?? (status === 409 ? problem('CLAIM_DECISION_CONFLICT') : undefined));
}

export function approveClaim(key, token, claim, chat) {
  return [
    ...submitClaim(key, token, claim),
    decideClaim(key, claim, 'approve', 200, 'owner',
      bodyCheck(eq('body.status', 'approved'), save(chat, 'body.conversationId'))),
  ];
}

export function seedClaimPosts(run, password, foundKeys, { reviewer = false, responses = {}, agedReturns = {}, expiredChat = false, closedPosts = {}, quotas = {} } = {}) {
  const accounts = Object.fromEntries([...['owner', 'first', 'second', 'outsider'], ...(reviewer ? ['reviewer'] : [])]
    .map((key, index) => [key, { id: randomUUID(), email: run + '-' + ['a', 'b', 'c', 'outsider', 'reviewer'][index] + '@example.test' }]));
  const hash = fixturePasswordHash(password);
  const values = { emailOutsider: accounts.outsider.email, emailReviewer: accounts.reviewer?.email ?? '' };
  const statements = Object.entries(accounts).map(([key, { id, email }]) =>
    "INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, role) " +
    "VALUES ('" + id + "', '" + email + "', '" + hash + "', now(), '" + (key === 'reviewer' ? 'admin' : 'member') + "');");
  if (reviewer) statements.push("INSERT INTO public.return_review_readers VALUES ('" + accounts.reviewer.id + "');");

  function addPost(key, type, status = 'open', visibility = 'visible') {
    const post = randomUUID();
    values[key + 'Post'] = post;
    statements.push(`INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at,
      published_at, status, visibility, author_display_name, author_account_id, share_url, custody, lifecycle_changed_at)
      VALUES ('${post}', '${type}', 'Ví thử nghiệm', 'Bài tích hợp Core.', 'accessories', 'vnu-xuan-thuy',
        now(), now(), '${status}', '${visibility}', 'Tác giả thử', '${accounts.owner.id}', '/posts/${post}',
        ${type === 'found' ? "'heldByFinder'" : 'NULL'}, now() - interval '168 hours');`);
    return post;
  }
  function interaction(post, kind, sender, status) {
    const id = randomUUID();
    const type = kind === 'claim' ? 'found' : 'lost';
    statements.push(`INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
      sender_account_id, status, author_readable)
      VALUES ('${kind}', '${id}', '${post}', '${type}', '${accounts[sender].id}', '${status}', true);`);
    return id;
  }

  for (const key of foundKeys) {
    const post = addPost(key, 'found');
    const questionId = randomUUID();
    values[key + 'Question'] = questionId;
    statements.push(`INSERT INTO public.published_verification_questions (post_id, position, question_id, text)
      VALUES ('${post}', 1, '${questionId}', '${question}');`);
  }
  for (const [key, age] of Object.entries(quotas)) {
    const post = values[key + 'Post'];
    for (const hours of [age, 100, 50]) {
      const id = interaction(post, 'claim', 'first', 'rejected');
      const at = "clock_timestamp() - interval '" + hours + " hours'";
      statements.push(`INSERT INTO public.claim_submissions (claim_id, post_id, created_at) VALUES ('${id}', '${post}', ${at});
        INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
        VALUES ('${randomUUID()}', 'claim', '${id}', '${post}', 'claimSubmitted', ${at});`);
    }
  }
  for (const [key, senders] of Object.entries(responses)) {
    const post = addPost(key, 'lost');
    for (const sender of senders) {
      const id = interaction(post, 'response', sender, 'pending');
      values[key + sender + 'Response'] = id;
      statements.push(`INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
        VALUES ('${id}', '${post}', 'Đã tìm được ví.', now(), now());`);
    }
  }
  for (const [key, { hours, finished = false }] of Object.entries(agedReturns)) {
    const post = addPost(key, 'found', finished ? 'returned' : 'pendingReturnConfirmation');
    const claim = interaction(post, 'claim', 'first', 'approved');
    const id = randomUUID();
    values[key + 'Return'] = id;
    const startedAt = "clock_timestamp() - interval '" + hours + " hours'";
    statements.push(`INSERT INTO public.post_returns (request_id, post_id, interaction_kind, interaction_id,
      initiator_id, counterpart_id, started_at, finished_at, status)
      VALUES ('${id}', '${post}', 'claim', '${claim}', '${accounts.owner.id}', '${accounts.first.id}',
      ${startedAt}, ${finished ? startedAt + " + interval '1 hour'" : 'NULL'}, '${finished ? 'confirmed' : 'pending'}');`);
  }
  for (const [key, visibility] of Object.entries(closedPosts)) addPost(key, 'found', 'closed', visibility);
  if (expiredChat) {
    const post = addPost('expiredChat', 'lost', 'closed');
    const response = interaction(post, 'response', 'first', 'accepted');
    const chat = randomUUID();
    const message = randomUUID();
    values.expiredConversation = chat;
    values.expiredMessage = message;
    statements.push(`UPDATE public.posts SET chat_read_only_since = now() - interval '13 months' WHERE post_id = '${post}';
      INSERT INTO public.claim_conversations (conversation_id, response_id, post_id, updated_at)
        VALUES ('${chat}', '${response}', '${post}', now());
      INSERT INTO public.conversation_messages (message_id, conversation_id, sender_account_id, text, sent_at)
        VALUES ('${message}', '${chat}', '${accounts.owner.id}', 'Tin đã hết hạn.', now() - interval '14 months');`);
  }
  sql(['BEGIN;', ...statements, 'COMMIT;'].join('\n'));
  return values;
}

export const finderResponse = (key, sender) => claimPost(key) + '/finder-responses/{{' + key + sender + 'Response}}';
export const decideResponse = (key, sender, decision, code, token, test) =>
  write('Quyết định phản hồi bài Lost', 'POST', finderResponse(key, sender) + '/decisions', code, { decision }, token, test);
