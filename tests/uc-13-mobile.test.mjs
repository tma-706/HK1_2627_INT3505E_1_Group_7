import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { setImmediate as settle } from 'node:timers/promises';
import { displayLocation, foundTimeLabel } from '../apps/mobile/src/features/feed/feed-post.ts';
import { configureGateway, gateway, gatewayFetch } from '../apps/mobile/src/api/gateway.ts';
import { readWithTimeout } from '../apps/mobile/src/features/feed/post-detail-requests.ts';

const mobile = new URL('../apps/mobile/src/', import.meta.url);
const hooks = registerHooks({ resolve(specifier, context, next) {
  return next(context.parentURL?.startsWith(mobile.href) && specifier === '../../api/gateway'
    ? specifier + '.ts' : specifier, context);
} });
const [{ loadPost }, { login }] = await Promise.all([
  import(new URL('features/feed/post-detail-api.ts', mobile)),
  import(new URL('features/auth/identity-api.ts', mobile)),
]).finally(() => hooks.deregister());

const postId = 'found/wallet #1';
const token = 'm'.repeat(43);
const origin = 'https://staging.example';
configureGateway(origin);
const detailUrl = origin + '/api/v1/posts/found%2Fwallet%20%231';
const publicPost = {
  postId, type: 'found', status: 'open', visibility: 'visible', title: 'Ví xanh',
  occurredAt: '2026-12-01T18:05:00.000Z', publishedAt: '2026-12-03T09:00:00.000Z',
  areaId: 'library', publicLocationLabel: 'Cổng phía bắc', photos: [],
};

test('UC-13 Mobile reads the same public detail for guest and member with no cache', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(publicPost));
  const signal = new AbortController().signal;
  assert.deepEqual(await loadPost(postId, undefined, signal), publicPost);
  assert.deepEqual(await loadPost(postId, token, signal), publicPost);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments), [
    [detailUrl, { cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' }, signal }],
    [detailUrl, { cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal }],
  ]);
});

test('UC-13 Mobile formats the public location and occurrence time, including historical areas', () => {
  assert.equal(displayLocation(publicPost.areaId, publicPost.publicLocationLabel), 'Cổng phía bắc · Thư viện');
  assert.equal(displayLocation('library'), 'Thư viện · VNU Xuân Thủy');
  assert.equal(displayLocation('retired-area', 'Cổng cũ'), 'Cổng cũ · Khu vực cũ');
  assert.equal(displayLocation('retired-area'), 'Khu vực cũ');
  assert.equal(foundTimeLabel(publicPost.occurredAt), '01:05 · 02/12/2026');
});

test('UC-13 Mobile distinguishes missing detail from temporary HTTP and network errors', async t => {
  const outcomes = [404, 503];
  const offline = new TypeError('offline');
  t.mock.method(globalThis, 'fetch', async () => {
    const status = outcomes.shift();
    if (status === undefined) throw offline;
    return new Response(null, { status });
  });
  const read = () => loadPost(postId, token, new AbortController().signal);
  assert.equal(await read(), null);
  await assert.rejects(read, { message: 'Chưa tải được bài.' });
  await assert.rejects(read, error => error === offline);
});

test('Staging Mobile routes sign-in and detail to the Core HTTPS origin', async t => {
  const serverSession = {
    accountId: 'demo-member', role: 'member', accessToken: token, tokenType: 'Bearer',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const outage = new TypeError('Network request failed');
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url === `${origin}/api/v1/auth/sessions`) return Response.json(serverSession);
    if (url === `${origin}/api/v1/posts/found%2Fwallet%20%231`) return Response.json(publicPost);
    throw outage;
  });
  configureGateway(`${origin}/`);
  const signal = new AbortController().signal;
  const issued = await login({ email: 'demo@example.test', password: 'demo-password' }, signal);
  assert.deepEqual(issued.session, serverSession);
  assert.deepEqual(await loadPost(postId, issued.session.accessToken, signal), publicPost);
  await assert.rejects(gatewayFetch(gateway('posts'), { signal }), error => error === outage);
  await assert.rejects(gatewayFetch('https://other.example/api/v1/posts', { signal }), /Địa chỉ API không hợp lệ/u);
  assert.equal(fetch.mock.callCount(), 3);
});

test('Mobile gateway requires an HTTPS origin', () => {
  for (const invalid of [undefined, 'http://staging.example', 'https://staging.example/api/v1', 'https://user@staging.example']) {
    assert.throws(() => configureGateway(invalid), /EXPO_PUBLIC_GATEWAY_URL/u);
  }
  assert.equal(gateway('posts'), origin + '/api/v1/posts');
});

test('UC-13 Mobile rejects detail for a different post or outside the public Found state', async t => {
  let payload;
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  for (const invalid of [null, { ...publicPost, postId: 'other-post' }, { ...publicPost, type: 'lost' },
    { ...publicPost, status: 'closed' }, { ...publicPost, visibility: 'hidden' }]) {
    payload = invalid;
    await assert.rejects(loadPost(postId, token, new AbortController().signal), { message: 'Chi tiết bài không hợp lệ.' });
  }
});

test('UC-13 Mobile ignores detail responses after leaving the screen', async t => {
  const read = Promise.withResolvers();
  const receive = t.mock.fn();
  const fail = t.mock.fn();
  let signal;
  const cancel = readWithTimeout(requestSignal => {
    signal = requestSignal;
    return read.promise;
  }, receive, fail);

  cancel();
  assert.equal(signal.aborted, true);
  read.resolve(publicPost);
  await settle();
  assert.equal(receive.mock.callCount(), 0);
  assert.equal(fail.mock.callCount(), 0);
});
