import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const mobile = new URL('../../apps/mobile/', import.meta.url);
const publicFeedSource = new URL('../../packages/public-feed/index.ts', import.meta.url).href;
const fixture = new URL('./mobile-native-fixture.mjs', import.meta.url).href;
const expoRequire = createRequire(import.meta.url);
const expoPackage = pathToFileURL(expoRequire.resolve('expo/package.json'));
const expoFormData = new URL('./src/winter/FormData.ts', expoPackage).href;
const expoMultipart = new URL('./src/winter/fetch/convertFormData.ts', expoPackage).href;
const expoBlobUtils = new URL('./src/utils/blobUtils.ts', expoPackage).href;
const expoSources = new Set([expoFormData, expoMultipart, expoBlobUtils]);
const bridges = new Set(['expo-crypto', 'expo-file-system', 'expo/fetch']);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(mobile.href)) {
      if (bridges.has(specifier)) return nextResolve(fixture, context);
      if (specifier.startsWith('.') && existsSync(new URL(specifier + '.ts', context.parentURL))) {
        return nextResolve(new URL(specifier + '.ts', context.parentURL).href, context);
      }
    }
    if (context.parentURL === expoMultipart && specifier === '../../utils/blobUtils') return nextResolve(expoBlobUtils, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if ((url.startsWith(mobile.href) && url.endsWith('.ts')) || url === publicFeedSource || expoSources.has(url)) {
      return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText };
    }
    return nextLoad(url, context);
  },
});
const [gateway, drafts, profile, images, photoUri, draftPhotos, native, expoForm, expoEncoder, accountFeed] =
  await Promise.all([
    ...['src/api/gateway.ts', 'src/features/posts/post-draft-api.ts', 'src/features/profile/profile-api.ts', 'src/api/image-upload.ts', 'src/shared/photo-uri.ts', 'src/features/posts/attach-draft-photos.ts']
      .map(path => new URL(path, mobile).href),
    fixture, expoFormData, expoMultipart, new URL('src/features/feed/account-feed.ts', mobile).href,
  ].map(url => import(url))).finally(() => hooks.deregister());

test('Android staging · tải ảnh bài và avatar theo grant, kể cả khi mất phản hồi xác nhận', async t => {
  const apiOrigin = 'https://api.example.test';
  const mediaOrigin = 'https://media.example.test';
  const target = mediaOrigin + '/campus-private';
  const preview = target + '/renditions/posts/post-test/photo.webp?X-Amz-Signature=fixture';
  const privatePreview = apiOrigin + '/_media/preview?token=fixture';
  const folder = mkdtempSync(join(tmpdir(), 'campus-mobile-photo-'));
  const file = join(folder, 'picked-without-extension');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWOQs4kCAAEwALUxTLj1AAAAAElFTkSuQmCC', 'base64');
  const webp = Buffer.from('UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoBAAEAAUAmJQBOl0AAjNAA/vhff9REQUksP0KNlEvmAAAA', 'base64');
  const jpegUri = new URL('./photo.jpg', import.meta.url);
  const jpeg = readFileSync(jpegUri);
  const webpFile = join(folder, 'provider-had-wrong-extension.jpg');
  writeFileSync(file, png);
  writeFileSync(webpFile, webp);
  const uri = 'content://com.example.photos/picked/image';
  native.setPickedFile(uri, { url: pathToFileURL(file), reportedSize: 0 });
  const expected = new Map([['image/png', png], ['image/webp', webp], ['image/jpeg', jpeg]]);
  const token = 'synthetic-staging-session';
  const signal = new AbortController().signal;
  const grants = new Map();
  const staged = { draftId: 'found-test', photoUploadIds: [] };
  let avatarUrl = null;
  const publications = new Map();
  const originalFormData = globalThis.FormData;
  globalThis.FormData = expoForm.installFormDataPatch(class { _parts = []; });
  t.after(() => {
    globalThis.FormData = originalFormData;
    native.clearPickedFiles();
    rmSync(folder, { recursive: true, force: true });
  });
  gateway.configureGateway(apiOrigin);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal, signal);
    if (url === target) {
      assert.equal(options.headers, undefined);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.deepEqual([...options.body.keys()], ['key', 'Content-Type', 'file']);
      const { body, boundary } = await expoEncoder.convertFormDataAsync(options.body);
      const wire = new Response(body, { headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary } });
      const parts = await wire.formData();
      const upload = grants.get(parts.get('key'));
      const photo = parts.get('file');
      assert.equal(photo.type, upload.contentType);
      assert.equal(parts.get('Content-Type'), photo.type);
      assert.deepEqual(Buffer.from(await photo.arrayBuffer()), expected.get(photo.type));
      upload.sent++;
      if (upload.id === 'renew-test-1') return new Response(null, { status: 403 });
      if (upload.id === 'found-test-2' && upload.sent === 1) throw new TypeError('Connection lost during transfer');
      if (upload.id === 'avatar-test' && upload.sent === 1) throw new TypeError('Connection lost during transfer');
      return new Response(null, { status: 204,
        headers: upload.id === 'avatar-test' ? {} : { 'x-amz-version-id': 'version-fixture' } });
    }
    assert.ok(url.startsWith(apiOrigin + '/api/v1/'));
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    const path = new URL(url).pathname.slice('/api/v1/'.length);
    if (path === 'post-drafts/no-media/uploads') {
      return Response.json({ statusCode: 404, error: 'Not Found' }, { status: 404 });
    }
    if (path === 'post-drafts/other-owner/uploads') {
      return Response.json({ code: 'RESOURCE_NOT_FOUND' }, { status: 404 });
    }
    if (path === 'post-drafts/full/uploads') {
      return Response.json({ code: 'UNPROCESSABLE_ENTITY', errors: [{ field: 'photoUploadIds', code: 'PHOTO_LIMIT_REACHED' }] },
        { status: 422 });
    }
    if (path === 'me/uploads' || path.endsWith('/uploads')) {
      const key = options.headers['Idempotency-Key'];
      assert.ok(key);
      const avatar = path === 'me/uploads';
      const { contentType } = JSON.parse(options.body);
      const bytes = expected.get(contentType);
      assert.ok(bytes);
      assert.deepEqual(JSON.parse(options.body), { ...(avatar && { purpose: 'avatar' }),
        sizeBytes: bytes.length, contentType, sha256: createHash('sha256').update(bytes).digest('hex') });
      const draftId = path.split('/')[1];
      const id = avatar ? 'avatar-test' : draftId === 'found-test'
        ? draftId + '-' + (contentType === 'image/png' ? '1' : '2')
        : draftId === 'renew-test' ? draftId + (grants.has('renew-test-1') ? '-2' : '-1') : draftId;
      const expires = new Date(Date.now() + 60_000).toISOString();
      const uploadExpiresAt = id === 'renew-test-1' ? new Date(Date.now() - 1000).toISOString() : expires;
      assert.ok(!grants.has(id));
      grants.set(id, { id, key, sent: 0, contentType, status: 'pendingUpload' });
      return Response.json({ uploadId: id, method: 'POST', uploadUrl: target,
        formFields: { key: id, 'Content-Type': contentType }, uploadExpiresAt, confirmationExpiresAt: expires });
    }
    if (path === 'me/profile') {
      if (options.method === 'PATCH') {
        assert.deepEqual(JSON.parse(options.body), { avatarUploadId: 'avatar-test' });
        avatarUrl = apiOrigin + '/api/v1/avatars/avatar-test';
      } else {
        assert.equal(options.method, 'GET');
      }
      return Response.json({ avatarUrl, displayName: 'Staging Member' });
    }
    if (path === 'post-drafts/found-test') {
      if (options.method === 'PATCH') Object.assign(staged, JSON.parse(options.body));
      return Response.json(staged);
    }
    if (path === 'post-drafts/found-test/publications') {
      assert.deepEqual(JSON.parse(options.body), { textReviewId: 'review-test' });
      if (publications.has(path)) return Response.json({ code: 'POST_DRAFT_CONFLICT' }, { status: 409 });
      const post = { postId: 'found-post', photoUploadIds: staged.photoUploadIds };
      publications.set(path, post);
      throw new TypeError('Connection lost after publication');
    }
    const [, id, confirmation] = path.split('/');
    const upload = grants.get(id);
    if (confirmation) {
      assert.deepEqual(JSON.parse(options.body), id === 'avatar-test' ? {} : { objectVersion: 'version-fixture' });
      upload.status = 'processing';
      if (id === 'lost-test') throw new TypeError('Connection lost after confirmation');
      return Response.json({ uploadId: id, status: upload.status }, { status: 202 });
    }
    assert.equal(path, 'uploads/' + id);
    if (upload.status === 'processing' && (id !== 'lost-test' || upload.checked)) upload.status = 'ready';
    upload.checked = true;
    return Response.json({ uploadId: id, status: upload.status, previewUrl: id === 'lost-test' ? privatePreview : preview });
  });

  const api = drafts.postDraftApi(token, signal);
  const lostPhoto = images.selectPhoto(jpegUri.href);
  assert.equal((await api.uploadPhoto('lost-test', lostPhoto)).status, 'processing');
  const lostReady = await api.uploadPhoto('lost-test', lostPhoto);
  assert.equal(lostReady.status, 'ready');
  assert.equal(lostReady.previewUrl, privatePreview);
  assert.ok(photoUri.displayablePhoto(lostReady.previewUrl));
  assert.equal(grants.get('lost-test').sent, 1);
  const expired = images.selectPhoto(uri);
  await assert.rejects(api.uploadPhoto('renew-test', expired), { status: 502, field: 'photos' });
  assert.equal((await api.uploadPhoto('renew-test', expired)).uploadId, 'renew-test-2');
  assert.notEqual(grants.get('renew-test-1').key, expired.key);
  assert.equal(grants.get('renew-test-2').key, expired.key);

  const found1 = images.selectPhoto(uri);
  const found2 = images.selectPhoto(pathToFileURL(webpFile).href);
  const attached = [];
  const pending = [found1, found2];
  const attach = async () => draftPhotos.attachDraftPhotos(api, signal, await api.draft('found-test'),
    pending, () => {}, photo => attached.push(photo));
  await assert.rejects(attach(), { status: 0, field: 'photos' });
  assert.deepEqual(attached, [found1]);
  assert.deepEqual((await api.draft('found-test')).photoUploadIds, ['found-test-1']);
  attached.length = 0;
  await attach();
  assert.deepEqual(attached, [found1, found2]);
  assert.deepEqual(staged.photoUploadIds, ['found-test-1', 'found-test-2']);
  assert.equal(grants.get('found-test-1').sent, 1);
  assert.equal(grants.get('found-test-2').sent, 2);
  assert.equal(grants.get('found-test-2').key, found2.key);
  assert.deepEqual(await Promise.all(staged.photoUploadIds.map(id => api.photo(id))).then(items => items.map(item => item.status)),
    ['ready', 'ready']);
  await assert.rejects(api.publish('found-test', 'review-test'), /Connection lost/);
  await assert.rejects(api.publish('found-test', 'review-test'), { status: 409 });
  assert.deepEqual([...publications.values()], [{ postId: 'found-post', photoUploadIds: ['found-test-1', 'found-test-2'] }]);

  assert.equal((await profile.loadProfile(token, signal)).avatarUrl, null);
  const avatar = images.selectPhoto(uri);
  await assert.rejects(profile.prepareAvatar(token, avatar, signal), { status: 0 });
  const avatarUploadId = await profile.prepareAvatar(token, avatar, signal);
  assert.equal(grants.get('avatar-test').key, avatar.key);
  assert.equal(grants.get('avatar-test').sent, 2);
  const saved = await profile.saveProfile(token, { avatarUploadId }, signal);
  assert.ok(photoUri.displayablePhoto(saved.avatarUrl));
  const reopened = await profile.loadProfile(token, signal);
  assert.equal(reopened.avatarUrl, saved.avatarUrl);
  assert.equal(reopened.displayName, 'Staging Member');
  assert.ok(photoUri.displayablePhoto(preview));
  assert.ok(!photoUri.displayablePhoto(mediaOrigin + '/_media/preview?token=fixture'));
  assert.ok(!photoUri.displayablePhoto(apiOrigin + '/_media/preview'));
  assert.ok(!photoUri.displayablePhoto('https://other.example.test/photo.png'));
  const invalid = join(folder, 'fake.png');
  writeFileSync(invalid, 'not an image');
  await assert.rejects(api.uploadPhoto('found-test', images.selectPhoto(pathToFileURL(invalid).href)),
    { status: 422, field: 'photos' });
  const oversized = join(folder, 'oversized.png');
  writeFileSync(oversized, png);
  truncateSync(oversized, 10_000_001);
  const oversizedUri = 'content://com.example.photos/picked/oversized';
  native.setPickedFile(oversizedUri, { url: pathToFileURL(oversized), reportedSize: 0 });
  await assert.rejects(api.uploadPhoto('found-test', images.selectPhoto(oversizedUri)), /Mỗi ảnh tối đa 10 MB/);
  await assert.rejects(api.uploadPhoto('no-media', images.selectPhoto(uri)),
    { status: 503, field: 'photos' });
  await assert.rejects(api.uploadPhoto('other-owner', images.selectPhoto(uri)),
    { status: 404, field: 'photos' });
  await assert.rejects(api.uploadPhoto('full', images.selectPhoto(uri)), /hết lượt tải ảnh/);
});


test('Bảng tin tài khoản bỏ qua cả các trang chỉ chứa bài của mình hoặc bài đã gửi yêu cầu', async t => {
  const origin = 'https://feed.example.test';
  const signal = new AbortController().signal;
  gateway.configureGateway(origin);
  const pages = {
    '/api/v1/me/posts?type=found': { items: [{ postId: 'owned-first' }], nextCursor: 'owned-next' },
    '/api/v1/me/posts?type=found&cursor=owned-next': { items: [{ postId: 'owned-later' }], nextCursor: null },
    '/api/v1/me/claims?role=sent': { items: [{ postId: 'pending', status: 'pending' }], nextCursor: 'claims-next' },
    '/api/v1/me/claims?role=sent&cursor=claims-next': { items: [{ postId: 'rejected', status: 'rejected' }], nextCursor: null },
    '/api/v1/posts?type=found': { items: [{ postId: 'owned-first' }, { postId: 'pending' }], nextCursor: 'public-next' },
    '/api/v1/posts?type=found&cursor=public-next': { items: [{ postId: 'owned-later' }, { postId: 'rejected' }, { postId: 'visible' }], nextCursor: 'end' },
    '/api/v1/posts?type=found&cursor=end': { items: [{ postId: 'pending' }], nextCursor: null },
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = url.slice(origin.length);
    assert.equal(options.signal, signal);
    assert.equal(options.headers.Authorization, path.startsWith('/api/v1/me/') ? 'Bearer member-token' : undefined);
    assert.ok(pages[path], path);
    return Response.json(pages[path]);
  });

  const excluded = await accountFeed.loadFeedExclusions('member-token', signal);
  assert.deepEqual(excluded, new Set(['owned-first', 'owned-later', 'pending', 'rejected']));
  assert.deepEqual(await accountFeed.loadVisibleFeedPage(excluded, signal), {
    items: [{ postId: 'visible' }], nextCursor: 'end',
  });
  assert.deepEqual(await accountFeed.loadVisibleFeedPage(excluded, signal, { cursor: 'end' }), { items: [], nextCursor: null });
  assert.deepEqual(await accountFeed.loadVisibleFeedPage(new Set(), signal), pages['/api/v1/posts?type=found']);
});


test('Làm mới Bảng tin xáo trộn bài hợp lệ giữa các trang và không lặp bài', async t => {
  const origin = 'https://shuffle.example.test';
  gateway.configureGateway(origin);
  const signal = new AbortController().signal;
  const cursors = [];
  t.mock.method(Math, 'random', () => 0);
  t.mock.method(globalThis, 'fetch', async url => {
    const cursor = new URL(url).searchParams.get('cursor');
    cursors.push(cursor);
    return Response.json(cursor === null
      ? { items: [{ postId: 'first' }, { postId: 'owned' }], nextCursor: 'next' }
      : { items: [{ postId: 'later' }, { postId: 'first' }, { postId: 'claimed' }], nextCursor: null });
  });
  const result = await accountFeed.loadVisibleFeedPage(new Set(['owned', 'claimed']), signal, { shuffle: true });
  assert.deepEqual(cursors, [null, 'next']);
  assert.deepEqual(result, { items: [{ postId: 'later' }, { postId: 'first' }], nextCursor: null });
});
