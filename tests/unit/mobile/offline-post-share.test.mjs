import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const shareModule = new URL('../../../apps/mobile/offline/share-post.ts', import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = context.parentURL === shareModule.href && specifier === '../feed-post'
      ? new URL('../feed-post.ts', shareModule).href : specifier;
    return nextResolve(resolved, context);
  },
});
const { createOfflinePostShare } = await import(shareModule.href).finally(() => hooks.deregister());

const post = {
  title: 'Ví xanh',
  areaId: 'library',
  publicLocationLabel: 'Sảnh thư viện',
  occurredAt: '2026-12-01T18:05:00.000Z',
  photos: [{ url: 'asset:/demo-posts/first.jpg' }, { url: 'file:///offline-media/second.jpg' }],
  privateNote: 'Ghi chú riêng',
  description: 'Mô tả ngoài phạm vi chia sẻ',
};
const details = 'Vị trí tìm thấy: Sảnh thư viện · Thư viện\nThời gian tìm thấy: 01:05 · 02/12/2026';

test('UC-14 offline shares public text directly when the post has no photos', async t => {
  const choose = t.mock.fn();
  const nativeShare = t.mock.fn();
  await createOfflinePostShare(choose, nativeShare)({ ...post, photos: [] });
  assert.equal(choose.mock.callCount(), 0);
  assert.deepEqual(nativeShare.mock.calls[0].arguments, [post.title, details, [], false]);
});

test('UC-14 offline sends all photos in order for both native share modes', async t => {
  const nativeShare = t.mock.fn();
  const paths = post.photos.map(photo => photo.url);
  await createOfflinePostShare(async () => 'photos', nativeShare)(post);
  await createOfflinePostShare(async () => 'card', nativeShare)(post);
  assert.deepEqual(nativeShare.mock.calls.map(call => call.arguments), [
    [post.title, details, paths, false],
    [post.title, details, paths, true],
  ]);
});

test('UC-14 offline ignores repeated taps during mode selection and native handoff', async t => {
  const choice = Promise.withResolvers();
  const handoff = Promise.withResolvers();
  const choose = t.mock.fn(() => choice.promise);
  const nativeShare = t.mock.fn(() => handoff.promise);
  const share = createOfflinePostShare(choose, nativeShare);
  const first = share(post);
  await share(post);
  assert.equal(choose.mock.callCount(), 1);
  choice.resolve('card');
  await Promise.resolve();
  assert.equal(nativeShare.mock.callCount(), 1);
  await share(post);
  assert.equal(nativeShare.mock.callCount(), 1);
  handoff.resolve();
  await first;
  await share(post);
  assert.equal(nativeShare.mock.callCount(), 2);
});

test('UC-14 offline cancellation skips native sharing and a native failure allows retry', async t => {
  const modes = [undefined, 'photos', 'card'];
  const nativeShare = t.mock.fn(async () => {
    if (nativeShare.mock.callCount() === 0) throw new Error('Cannot open Android chooser');
  });
  const share = createOfflinePostShare(async () => modes.shift(), nativeShare);
  await share(post);
  assert.equal(nativeShare.mock.callCount(), 0);
  await assert.rejects(share(post), /Cannot open Android chooser/);
  await share(post);
  assert.deepEqual(nativeShare.mock.calls[1].arguments, [post.title, details, post.photos.map(photo => photo.url), true]);
});
