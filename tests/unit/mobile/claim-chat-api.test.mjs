import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { configureGateway } from '../../../apps/mobile/src/shared/api/gateway.ts';

const claimApi = new URL('../../../apps/mobile/src/features/claims/claim-chat-api.ts', import.meta.url).href;
const readStateModule = new URL('../../../apps/mobile/src/features/claims/notification-read-state.ts', import.meta.url).href;
const stubFileSystem = 'data:text/javascript,' + encodeURIComponent(`
  export const files = new Map();
  export const Paths = { document: '/test' };
  export class File {
    constructor(dir, name) { this.key = dir + '/' + name; }
    get exists() { return files.has(this.key); }
    textSync() { return files.get(this.key); }
    create() { files.set(this.key, ''); }
    write(value) { files.set(this.key, value); }
  }
`);
const metroImports = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === readStateModule || context.parentURL?.startsWith(readStateModule + '?')) {
    if (specifier === 'expo-file-system') return next(stubFileSystem, context);
    if (specifier === './claim-chat-api') return next(claimApi, context);
  }
  return next(context.parentURL === claimApi && specifier === '../../shared/api/gateway' ? specifier + '.ts' : specifier, context);
} });
const { decideClaim, getClaim, getVerificationQuestions, listMyClaims, submitClaim } = await import(claimApi);
const { isNotificationRead, markNotificationRead, countUnreadNotifications } = await import(readStateModule);
const { isNotificationRead: reopenedIsRead } = await import(readStateModule + '?reopened');
const { files } = await import(stubFileSystem);
metroImports.deregister();

const origin = 'https://staging.example';
const token = 'm'.repeat(43);
const postId = 'found/wallet #1';
const claimId = 'claim #1';
const answers = [{ questionId: 'question-1', answer: 'Đường chỉ màu xanh.' }];

function mockGateway(t, respond) {
  configureGateway(origin);
  return t.mock.method(globalThis, 'fetch', respond);
}

test('UC-20 preserves unambiguous old marks and handles collisions per item across pages and app restarts', async t => {
  const oldFile = '/test/notification-read-reader.json';
  const oldSaved = JSON.stringify(['shared', 'bare-legacy-id', JSON.stringify(['newMessage', 'm:shared'])]);
  files.set(oldFile, oldSaved);
  const history = { event: 'legacyReturnActivity', notificationId: 'l:shared', previousNotificationId: null, read: false };
  const message = { event: 'newMessage', notificationId: 'm:shared', previousNotificationId: null, read: false };
  const previous = { ...history, notificationId: 'l:bare-legacy-id', previousNotificationId: 'bare-legacy-id' };
  assert.equal(isNotificationRead('reader', previous), true);
  assert.equal(isNotificationRead('other-account', previous), false);
  assert.equal(isNotificationRead('reader', history), false);
  assert.equal(isNotificationRead('reader', message), false);
  const signal = new AbortController().signal;
  const count = () => countUnreadNotifications('reader', token, signal);
  mockGateway(t, async (url, request) => {
    assert.equal(request.headers.Authorization, `Bearer ${token}`);
    return new URL(url).searchParams.has('cursor')
      ? Response.json({ items: [message, previous], nextCursor: null })
      : Response.json({ items: [history], nextCursor: 'second' });
  });
  assert.equal(await count(), 2);
  markNotificationRead('reader', history);
  assert.equal(await count(), 1);
  assert.equal(reopenedIsRead('reader', history), true);
  assert.equal(reopenedIsRead('reader', message), false);
  assert.equal(reopenedIsRead('other-account', history), false);
  assert.equal(files.get(oldFile), oldSaved);
});

test('UC-15 sends the claim once and surfaces a lost HTTP response', async t => {
  const outage = new TypeError('Network request failed');
  const fetch = mockGateway(t, async () => { throw outage; });
  const signal = new AbortController().signal;
  await assert.rejects(submitClaim(token, postId, { answers }, signal), error => error === outage);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${origin}/api/v1/posts/found%2Fwallet%20%231/claims`);
  assert.equal(request.method, 'POST');
  assert.equal(request.signal, signal);
  assert.equal(request.cache, 'no-store');
  assert.equal(request.headers.Authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(request.body), { answers });
});

test('UC-15 reads the answers error code and accepts only valid quota delays', async t => {
  const outcomes = [
    Response.json({ code: 'BUSINESS_RULE_VIOLATION', errors: [{ field: 'answers', code: 'CLAIM_QUESTIONS_CHANGED' }] }, { status: 422 }),
    ...['20', '0', '0.5', '2592001'].map(delay => Response.json({ code: 'CLAIM_ATTEMPT_LIMIT' },
      { status: 429, headers: { 'Retry-After': delay } })),
  ];
  mockGateway(t, async () => outcomes.shift());
  const submit = () => submitClaim(token, postId, { answers }, new AbortController().signal);
  await assert.rejects(submit, { status: 422, code: 'BUSINESS_RULE_VIOLATION', answersCode: 'CLAIM_QUESTIONS_CHANGED' });
  await assert.rejects(submit, { status: 429, retryAfter: 20 });
  for (let i = 0; i < 3; i++) await assert.rejects(submit, error => error.status === 429 && error.retryAfter === undefined);
});

test('UC-15 scopes the requests to the current bearer, opaque cursor and selected claim', async t => {
  const fetch = mockGateway(t, async () => Response.json({}));
  const signal = new AbortController().signal;
  await getVerificationQuestions(token, postId, false, signal);
  await listMyClaims(token, 'cursor/+?', signal);
  await getClaim(token, postId, claimId, signal);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [url, request] }) => [url, request.headers.Authorization, request.signal]), [
    [`${origin}/api/v1/posts/found%2Fwallet%20%231/claim-questions`, `Bearer ${token}`, signal],
    [`${origin}/api/v1/me/claims?role=sent&cursor=cursor%2F%2B%3F`, `Bearer ${token}`, signal],
    [`${origin}/api/v1/posts/found%2Fwallet%20%231/claims/claim%20%231`, `Bearer ${token}`, signal],
  ]);
});

test('UC-16 does not retry a decision after a lost response and allows a read of the same claim', async t => {
  const receipt = { postId, claimId, status: 'approved', conversationId: 'chat-1' };
  const expected = `${origin}/api/v1/posts/found%2Fwallet%20%231/claims/claim%20%231`;
  const outage = new TypeError('Network request failed');
  const writeSignal = new AbortController().signal;
  const readSignal = new AbortController().signal;
  const fetch = mockGateway(t, async (url, request) => {
    assert.equal(request.headers.Authorization, `Bearer ${token}`);
    assert.equal(request.cache, 'no-store');
    if (request.method === 'POST') {
      assert.equal(url, expected + '/decisions');
      assert.equal(request.signal, writeSignal);
      assert.deepEqual(JSON.parse(request.body), { decision: 'approve' });
      throw outage;
    }
    assert.equal(request.method, 'GET');
    assert.equal(url, expected);
    assert.equal(request.signal, readSignal);
    return Response.json(receipt);
  });
  await assert.rejects(decideClaim(token, postId, claimId, { decision: 'approve' }, writeSignal), error => error === outage);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(await getClaim(token, postId, claimId, readSignal), receipt);
  assert.equal(fetch.mock.callCount(), 2);
});
