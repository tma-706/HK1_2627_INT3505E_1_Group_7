import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { displayLocation, foundTimeLabel } from '../apps/mobile/src/features/feed/feed-post.ts';
import { displayablePhoto } from '../apps/mobile/src/shared/photo-uri.ts';
import { readWithTimeout } from '../apps/mobile/src/features/feed/post-detail-requests.ts';

const detailApi = new URL('../apps/mobile/src/features/feed/post-detail-api.ts', import.meta.url);
const gatewayModule = new URL('../apps/mobile/src/api/gateway.ts', import.meta.url);
const gatewayOrigin = 'https://gateway.example.test';
process.env.EXPO_PUBLIC_GATEWAY_URL = gatewayOrigin;

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../../api/gateway' && context.parentURL === detailApi.href) {
      return nextResolve(gatewayModule.href, context);
    }
    if (specifier === 'expo/fetch' && context.parentURL === gatewayModule.href) {
      return nextResolve('data:text/javascript,export const fetch = (...args) => globalThis.fetch(...args)', context);
    }
    return nextResolve(specifier, context);
  },
});
test.after(() => hooks.deregister());
const { loadPost } = await import(detailApi.href);

const postId = 'found/wallet #1';
const token = 'm'.repeat(43);
const detailUrl = gatewayOrigin + '/api/v1/posts/found%2Fwallet%20%231';
const publicPost = {
  postId, type: 'found', status: 'open', visibility: 'visible', title: 'Ví xanh',
  occurredAt: '2026-12-01T18:05:00.000Z', publishedAt: '2026-12-03T09:00:00.000Z',
  areaId: 'library', publicLocationLabel: 'Cổng phía bắc', photos: [],
};

function mockTransport(t, respond) {
  return t.mock.method(globalThis, 'fetch', respond);
}

test('UC-13 Mobile reads the same public detail for guest and member with no cache', async t => {
  const fetch = mockTransport(t, async () => Response.json(publicPost));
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

test('UC-13 Mobile allows Core HTTPS photos in its public cards', () => {
  assert.equal(displayablePhoto(gatewayOrigin + '/api/v1/posts/fixture-found-keys/photos/1'), true);
  assert.equal(displayablePhoto('http://gateway.example.test/1'), false);
  assert.equal(displayablePhoto('file:///local/post.jpg'), false);
  assert.equal(displayablePhoto(null), false);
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
