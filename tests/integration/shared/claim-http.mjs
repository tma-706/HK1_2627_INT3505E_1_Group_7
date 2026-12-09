import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fixturePasswordHash, sql } from '../fixtures.mjs';

export const { escapeLiteral } = createRequire(new URL('../../../apps/core/package.json', import.meta.url))('pg');
const password = 'integration-only-claim-chat-password';

function makeAccount() {
  const id = randomUUID();
  return { id, email: 'claim-chat-' + id + '@example.test' };
}

function makePost() {
  return { id: randomUUID(), question: randomUUID() };
}

export function claimApi(gateway) {
  async function request(path, session, method = 'GET', body) {
    return fetch(new URL('/api/v1/' + path, gateway), {
      method, signal: AbortSignal.timeout(15000), redirect: 'error',
      headers: {
        ...(session && { Authorization: 'Bearer ' + session.accessToken }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function api(path, status, session, method = 'GET', body) {
    const response = await request(path, session, method, body);
    assert.equal(response.status, status, method + ' ' + path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (status >= 400) assert.match(response.headers.get('content-type') ?? '', /^application\/problem\+json/);
    const value = await response.json();
    if (status >= 400) assert.equal(value.status, status);
    return { value, location: response.headers.get('location') };
  }

  async function login(account) {
    const { value } = await api('auth/sessions', 200, undefined, 'POST', { email: account.email, password });
    assert.equal(value.accountId, account.id);
    return value;
  }

  async function submit(post, session) {
    const base = 'posts/' + post.id;
    const { value: { questions } } = await api(base + '/claim-questions', 200, session);
    assert.deepEqual(questions.map(question => question.questionId), [post.question]);
    const answers = [{ questionId: questions[0].questionId, answer: 'Có đường chỉ xanh ở mặt trong.' }];
    const { value: claim, location } = await api(base + '/claims', 201, session, 'POST', { answers });
    assert.equal(location, '/api/v1/' + base + '/claims/' + claim.claimId);
    assert.equal(claim.status, 'pending');
    assert.equal(claim.conversationId, null);
    assert.deepEqual(claim.answers, answers);
    return claim;
  }

  async function setup() {
    const ownerAccount = makeAccount();
    const firstAccount = makeAccount();
    const secondAccount = makeAccount();
    const outsiderAccount = makeAccount();
    const post = makePost();
    const rejectionPost = makePost();
    const hash = escapeLiteral(fixturePasswordHash(password));
    const accountValues = [ownerAccount, firstAccount, secondAccount, outsiderAccount].map(account =>
      '(' + [escapeLiteral(account.id), escapeLiteral(account.email), hash,
        'clock_timestamp()'].join(',') + ')');
    const postValues = [post, rejectionPost].map(({ id }) => "('" + id + "', 'found', 'Ví thử nghiệm', " +
      "'Một chiếc ví được tìm thấy gần thư viện.', 'accessories', 'vnu-xuan-thuy', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, " +
      "'open', 'visible', 'Người nhặt thử nghiệm', '" + ownerAccount.id + "', '/posts/" + id + "', 'heldByFinder')");
    const questionValues = [post, rejectionPost].map(({ id, question }) =>
      "('" + id + "', 1, '" + question + "', 'Bên trong ví có dấu hiệu gì?')");
    await sql(
      'BEGIN; INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at) VALUES ' +
      accountValues.join(',') + '; INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, ' +
      'occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url, custody) VALUES ' +
      postValues.join(',') + '; INSERT INTO public.published_verification_questions (post_id, position, question_id, text) VALUES ' +
      questionValues.join(',') + '; COMMIT;',
    );

    const owner = await login(ownerAccount);
    const first = await login(firstAccount);
    const second = await login(secondAccount);
    const outsider = await login(outsiderAccount);
    return { owner, first, second, outsider, firstAccount, post, rejectionPost };
  }
  async function approve(post, owner, claimant) {
    const claim = await submit(post, claimant);
    return (await api('posts/' + post.id + '/claims/' + claim.claimId + '/decisions',
      200, owner, 'POST', { decision: 'approve' })).value;
  }

  return { api, request, login, submit, setup, approve };
}

export async function seedFinderResponse(ownerId, senderId, lost = randomUUID()) {
  const response = randomUUID();
  await sql(`BEGIN;
    INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
      occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url)
    VALUES ('${lost}', 'lost', 'Bài mất tổng hợp', 'Ví bị mất ở thư viện.', 'accessories', 'vnu-xuan-thuy',
      now(), now(), 'open', 'visible', 'Người đăng thử nghiệm', '${ownerId}', '/posts/${lost}')
    ON CONFLICT (post_id) DO NOTHING;
    INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
      sender_account_id, status, author_readable)
    VALUES ('response', '${response}', '${lost}', 'lost', '${senderId}', 'pending', true);
    INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
    VALUES ('${response}', '${lost}', 'Đã tìm được ví.', now(), now());
    COMMIT;`);
  return `posts/${lost}/finder-responses/${response}`;
}
