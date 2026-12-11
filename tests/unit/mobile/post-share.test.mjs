import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { configureGateway } from '../../../apps/mobile/src/shared/api/gateway.ts';

const shareModule = new URL('../../../apps/mobile/src/features/discovery/post-share.ts', import.meta.url).href;
const publicApi = new URL('./public-post-api.ts', shareModule).href;
const nativeStubs = new Map(Object.entries({
  expo: 'export const requireNativeModule = () => ({ open: (...args) => globalThis.capturePostShare(...args) });',
  'expo-crypto': 'export const randomUUID = () => "test-photo";',
  'expo-file-system': `
    export const Paths = { cache: 'file:///cache' };
    export class Directory { create() {} list() { return []; } }
    export class File {
      uri = 'file:///cache/post-share/test-photo.webp';
      write(bytes) { globalThis.capturePostPhoto(bytes); }
    }
  `,
  'expo-file-system/legacy': 'export const getContentUriAsync = async () => "content://test/photo.webp";',
}));
const metroImports = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === shareModule || context.parentURL === publicApi) {
    const stub = nativeStubs.get(specifier);
    if (stub) return next('data:text/javascript,' + encodeURIComponent(stub), context);
    if (specifier.startsWith('.')) return next(specifier + '.ts', context);
  }
  return next(specifier, context);
} });
const { sharePublicPost } = await import(shareModule).finally(() => metroImports.deregister());

const origin = 'https://staging.example';
const postId = 'found/wallet';
const detail = origin + '/api/v1/posts/found%2Fwallet';
const photo = detail + '/photos/photo%201';
const post = {
  postId, type: 'found', status: 'open', visibility: 'visible', title: 'Ví xanh',
  occurredAt: '2026-12-01T18:05:00Z', areaId: 'library', publicLocationLabel: 'Cổng phía bắc',
  photos: [{ imageId: 'photo 1' }, { imageId: 'other' }],
  shareUrl: origin + '/share/posts/found%2Fwallet',
  privateNote: 'Không được chia sẻ',
};

function prepare(t, responses) {
  configureGateway(origin);
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const sent = [];
  const files = [];
  globalThis.capturePostShare = (...args) => sent.push(args);
  globalThis.capturePostPhoto = bytes => files.push([...bytes]);
  t.after(() => {
    delete globalThis.capturePostShare;
    delete globalThis.capturePostPhoto;
  });
  return { fetch, sent, files };
}

test('UC-14 shares the first public photo and the public summary together with no credentials', async t => {
  const { fetch, sent, files } = prepare(t, [
    Response.json(post),
    new Response(Uint8Array.of(1, 2, 3), { headers: { 'Content-Type': 'image/webp' } }),
  ]);
  assert.equal(await sharePublicPost(postId, new AbortController().signal), 'opened');
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [detail, photo]);
  for (const { arguments: [, options] } of fetch.mock.calls) {
    assert.equal(options.cache, 'no-store');
    assert.equal(new Headers(options.headers).has('authorization'), false);
  }
  assert.deepEqual(files, [[1, 2, 3]]);
  assert.deepEqual(sent, [[
    ['Ví xanh', 'Vị trí nhặt Cổng phía bắc · Thư viện', 'Thời gian nhặt 01:05 · 02/12/2026', post.shareUrl].join('\n'),
    'content://test/photo.webp',
  ]]);
});

test('UC-14 shares updated text when a public image fails and its post is still available', async t => {
  const updated = { ...post, title: 'Ví xanh đã cập nhật' };
  const { fetch, sent } = prepare(t, [Response.json(post), new Response(null, { status: 503 }), Response.json(updated)]);
  assert.equal(await sharePublicPost(postId, new AbortController().signal), 'opened');
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [detail, photo, detail]);
  assert.match(sent[0][0], /^Ví xanh đã cập nhật/u);
  assert.equal(sent[0][1], null);
});

test('UC-14 stops when a photo failure is followed by a post that is no longer public', async t => {
  const { sent } = prepare(t, [Response.json(post), new Response(null, { status: 404 }), new Response(null, { status: 404 })]);
  assert.equal(await sharePublicPost(postId, new AbortController().signal), 'missing');
  assert.deepEqual(sent, []);
});

test('UC-14 shares without an attachment when the public post has no images', async t => {
  const { fetch, sent } = prepare(t, [Response.json({ ...post, photos: [] })]);
  assert.equal(await sharePublicPost(postId, new AbortController().signal), 'opened');
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(sent[0][1], null);
});

test('UC-14 ignores a detail response arriving after leaving the screen', async t => {
  const response = Promise.withResolvers();
  const { sent } = prepare(t, [response.promise]);
  const controller = new AbortController();
  const share = sharePublicPost(postId, controller.signal);
  controller.abort();
  response.resolve(Response.json(post));
  assert.equal(await share, undefined);
  assert.deepEqual(sent, []);
});
