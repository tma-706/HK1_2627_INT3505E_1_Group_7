import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { displayLocation, foundTimeLabel } from '../../../apps/mobile/src/features/discovery/feed-post.ts';
import { configureGateway, gateway, gatewayFetch } from '../../../apps/mobile/src/shared/api/gateway.ts';
import { readWithTimeout } from '../../../apps/mobile/src/shared/api/read-with-timeout.ts';

const identityApi = new URL('../../../apps/mobile/src/features/identity/identity-api.ts', import.meta.url).href;
const publicPostApi = new URL('../../../apps/mobile/src/features/discovery/public-post-api.ts', import.meta.url).href;
const metroImports = registerHooks({ resolve(specifier, context, next) {
  const usesGateway = (context.parentURL === identityApi || context.parentURL === publicPostApi)
    && specifier === '../../shared/api/gateway';
  return next(usesGateway ? specifier + '.ts' : specifier, context);
} });
const [{ login }, { loadPost }] = await Promise.all([import(identityApi), import(publicPostApi)])
  .finally(() => metroImports.deregister());

const postId = 'found/wallet #1';
const token = 'm'.repeat(43);
const origin = 'https://staging.example';
const detailUrl = origin + '/api/v1/posts/found%2Fwallet%20%231';
const publicPost = {
  postId, type: 'found', status: 'open', visibility: 'visible', title: 'Ví xanh',
  occurredAt: '2026-12-01T18:05:00.000Z', publishedAt: '2026-12-03T09:00:00.000Z',
  areaId: 'library', publicLocationLabel: 'Cổng phía bắc', photos: [],
};

function mockTransport(t, respond) {
  configureGateway(origin);
  return t.mock.method(globalThis, 'fetch', respond);
}

test('UC-13 Mobile reads the same public detail for guest and member with no cache', async t => {
  const fetch = mockTransport(t, async () => Response.json(publicPost));
  const signal = new AbortController().signal;
  assert.deepEqual(await loadPost(postId, undefined, signal), publicPost);
  assert.deepEqual(await loadPost(postId, token, signal), publicPost);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments), [
    [detailUrl, { redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json' }, signal }],
    [detailUrl, { redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal }],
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
  mockTransport(t, async () => {
    const status = outcomes.shift();
    if (status === undefined) throw offline;
    return new Response(null, { status });
  });
  const read = () => loadPost(postId, token, new AbortController().signal);
  assert.equal(await read(), null);
  await assert.rejects(read, { message: 'Chưa tải được bài.' });
  await assert.rejects(read, error => error === offline);
});

test('Mobile sign-in and detail use the configured HTTPS origin and surface network failures', async t => {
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
  assert.throws(() => configureGateway(), /HTTPS/u);
  assert.throws(() => configureGateway('http://staging.example'), /HTTPS/u);
  configureGateway(`${origin}/`);
  const signal = new AbortController().signal;
  const issued = await login({ email: 'demo@example.test', password: 'demo-password' }, signal);
  assert.deepEqual(issued.session, serverSession);
  assert.deepEqual(await loadPost(postId, issued.session.accessToken, signal), publicPost);
  await assert.rejects(gatewayFetch(gateway('posts'), { signal }), error => error === outage);
  await assert.rejects(gatewayFetch('https://other.example/api/v1/posts', { signal }), /Địa chỉ API không hợp lệ/u);
  assert.equal(fetch.mock.callCount(), 3);
});

test('UC-13 Mobile rejects detail for a different post or outside the public Found state', async t => {
  let payload;
  mockTransport(t, async () => Response.json(payload));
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
