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
const fixture = new URL('./mobile-native-fixture.mjs', import.meta.url).href;
const expoRequire = createRequire(import.meta.url);
const expoPackage = pathToFileURL(expoRequire.resolve('expo/package.json'));
const expoFormData = new URL('./src/winter/FormData.ts', expoPackage).href;
const expoMultipart = new URL('./src/winter/fetch/convertFormData.ts', expoPackage).href;
const expoBlobUtils = new URL('./src/utils/blobUtils.ts', expoPackage).href;
const expoSources = new Set([expoFormData, expoMultipart, expoBlobUtils]);
const bridges = new Set(['expo', 'expo-crypto', 'expo-sqlite', 'expo-file-system', 'expo-image-manipulator', 'expo/fetch']);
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
    if ((url.startsWith(mobile.href) && url.endsWith('.ts')) || expoSources.has(url)) {
      return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText };
    }
    return nextLoad(url, context);
  },
});
const [identity, adapter, storage, share, drafts, profile, images, photoUri, native, expoForm, expoEncoder] =
  await Promise.all([
    ...['identity-api.ts', 'offline/api.ts', 'offline/storage.ts', 'offline/share-post.ts', 'found-post-api.ts',
      'profile-api.ts', 'image-upload.ts', 'photo-uri.ts'].map(path => new URL(path, mobile).href),
    fixture, expoFormData, expoMultipart,
  ].map(url => import(url))).finally(() => hooks.deregister());
identity.registerLocalGateway(adapter.offlineFetch);

const password = 'SyntheticOfflinePassword';
const userA = { email: 'alice@example.test', password };
const userB = { email: 'bob@example.test', password };
const date = '2026-12-04T08:00:00Z';
const center = { latitude: 21.037, longitude: 105.782 };
const lostInput = { type: 'lost', title: 'Ví thử bị mất', description: 'Chi tiết riêng của bài báo mất.',
  occurredAt: date, location: { kind: 'circle', center, radiusM: 60 } };
const foundInput = { type: 'found', title: 'Ví thử được nhặt', description: 'Ví ở gần thư viện. Email bob@example.test',
  occurredAt: date, location: { kind: 'point', point: center }, privateNote: 'Ghi chú chỉ cho A', custody: 'heldByFinder' };

async function request(path, expected, { method = 'GET', token, body } = {}) {
  const response = await identity.gatewayFetch(identity.gateway(path), {
    method, headers: token ? { Authorization: 'Bearer ' + token } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  return response.status === 204 ? undefined : response.json();
}

const action = (path, expected, token, body, method = 'POST') => request(path, expected, { method, token, body });
async function login(user) {
  const result = await identity.login(user, new AbortController().signal);
  assert.equal(result.response.status, 200);
  assert.equal(result.session.role, 'member');
  return result.session.accessToken;
}

let owner, lost, found, draftPath, memberB;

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
  const staged = { photoUploadIds: [] };
  let avatarUrl = null;
  const publications = new Map();
  const originalFormData = globalThis.FormData;
  globalThis.FormData = expoForm.installFormDataPatch(class { _parts = []; });
  t.after(() => {
    globalThis.FormData = originalFormData;
    identity.configureGateway('offline');
    native.clearPickedFiles();
    rmSync(folder, { recursive: true, force: true });
  });
  identity.configureGateway('https', apiOrigin);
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

  const found1 = await api.uploadPhoto('found-test', images.selectPhoto(uri));
  assert.equal(found1.status, 'processing');
  await api.update('found-test', { photoUploadIds: [found1.uploadId] });
  const found2 = images.selectPhoto(pathToFileURL(webpFile).href);
  await assert.rejects(api.uploadPhoto('found-test', found2), { status: 0, field: 'photos' });
  assert.deepEqual((await api.draft('found-test')).photoUploadIds, [found1.uploadId]);
  assert.equal((await api.uploadPhoto('found-test', found2)).status, 'processing');
  await api.update('found-test', { photoUploadIds: [found1.uploadId, 'found-test-2'] });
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

test('UC01 · tài khoản SQLite chuẩn hóa email và chặn đăng ký trùng', async () => {
  const signal = new AbortController().signal;
  assert.equal((await identity.register(userA, signal)).status, 201);
  assert.equal((await identity.register({ ...userA, email: userA.email.toUpperCase() }, signal)).status, 409);
  assert.equal((await identity.register(userB, signal)).status, 201);
});

test('UC02 · đăng nhập và đăng xuất đóng quyền đọc riêng', async () => {
  await action('auth/sessions', 401, undefined, { ...userA, password: 'wrong' });
  const token = await login(userA);
  await request('me/profile', 200, { token });
  await request('auth/sessions/current', 204, { token, method: 'DELETE' });
  await request('me/profile', 401, { token });
  owner = await login(userA);
});

test('UC04 · thành viên cập nhật và đọc lại hồ sơ SQLite', async () => {
  const profile = await request('me/profile', 200, { token: owner });
  assert.equal(profile.email, userA.email);
  await action('me/profile', 200, owner, { displayName: 'A' }, 'PATCH');
  assert.equal((await request('me/profile', 200, { token: owner })).displayName, 'A');
});

test('UC05 · tác giả lưu bài báo mất riêng tư và gọi xác nhận lặp', async () => {
  const draft = await action('post-drafts', 201, owner, lostInput);
  const target = 'post-drafts/' + draft.draftId + '/publications';
  lost = await action(target, 201, owner, {});
  assert.equal((await action(target, 201, owner, {})).postId, lost.postId);
  assert.equal((await request('me/posts/' + lost.postId, 200, { token: owner })).type, 'lost');
  await request('posts/' + lost.postId, 404);
});

test('UC07 · tác giả lưu câu hỏi ở biên một ký tự và từ chối danh sách rỗng', async () => {
  const draft = await action('post-drafts', 201, owner, foundInput);
  draftPath = 'post-drafts/' + draft.draftId;
  await action(draftPath + '/verification-questions', 400, owner, { questions: [] }, 'PUT');
  const result = await action(draftPath + '/verification-questions', 200, owner, { questions: ['?'] }, 'PUT');
  assert.equal(result.questions[0].text, '?');
});

test('UC25 · gợi ý mẫu không ghi đè câu hỏi', async () => {
  const result = await action(draftPath + '/verification-question-suggestions', 200, owner);
  assert.ok(result.questions.length >= 3);
  assert.equal((await request(draftPath, 200, { token: owner })).verificationQuestions[0].text, '?');
});

test('UC06 · SQLite giữ đúng một bài Found với hai ảnh khi gọi xuất bản lặp', async () => {
  const missing = await action(draftPath + '/publications', 422, owner, {});
  assert.equal(missing.code, 'PHOTO_REQUIRED');
  const own = await request('me/profile', 200, { token: owner });
  const draftId = draftPath.split('/')[1];
  // Seed the state returned by the native image adapter; this verifies SQLite publication.
  storage.offlineDb().runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, 1)', 'ready-photo', own.accountId, draftId,
    'file:///synthetic-original.jpg', 'file:///synthetic-processed.jpg');
  storage.offlineDb().runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, 1)', 'ready-photo-2', own.accountId, draftId,
    'file:///synthetic-original-2.jpg', 'file:///synthetic-processed-2.jpg');
  await action(draftPath, 200, owner, { photoUploadIds: ['ready-photo', 'ready-photo-2'] }, 'PATCH');
  const review = await action(draftPath + '/text-redaction-reviews', 201, owner,
    { title: foundInput.title, description: foundInput.description });
  found = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  const retry = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  assert.equal(retry.postId, found.postId);
  assert.equal(found.status, 'open');
  assert.deepEqual(found.photos.map(photo => photo.url), ['file:///synthetic-processed.jpg', 'file:///synthetic-processed-2.jpg']);
});

test('UC23 · bản công khai đã che email, ghi chú riêng được đọc chính chủ', async () => {
  const publicPost = await request('posts/' + found.postId, 200);
  assert.match(publicPost.description, /\[đã che\]/);
  assert.ok(!publicPost.description.includes(userB.email));
  assert.ok(!('privateNote' in publicPost));
  assert.equal((await request('me/posts/' + found.postId, 200, { token: owner })).privateNote, foundInput.privateNote);
});

test('UC09 · tác giả chỉnh câu hỏi trên bài Found đã lưu', async () => {
  const path = 'posts/' + found.postId + '/verification-questions';
  await action(path, 200, owner, { questions: ['Chi tiết riêng?'] }, 'PUT');
  const { questions } = await request(path, 200, { token: owner });
  assert.deepEqual(questions.map(question => question.text), ['Chi tiết riêng?']);
  await request(path, 401);
});

test('UC08 · A thấy đúng bài của mình, B có danh sách trống', async () => {
  const ownerPage = await request('me/posts?type=found', 200, { token: owner });
  assert.deepEqual(ownerPage.items.map(item => item.postId), [found.postId]);
  memberB = await login(userB);
  assert.deepEqual((await request('me/posts?type=found', 200, { token: memberB })).items, []);
  await request('me/posts/' + found.postId, 404, { token: memberB });
});

test('UC11 · bảng tin SQLite chứa bài Found mới và bài mẫu, không có Lost', async () => {
  const result = await request('posts?type=found', 200);
  assert.equal(result.items[0].postId, found.postId);
  assert.ok(result.items.some(item => item.postId === 'fixture-found-keys'));
  assert.ok(result.items.every(item => item.type === 'found'));
});

test('UC12 · B tìm theo từ khóa và ngày, thấy đúng một bài của A', async () => {
  const query = new URLSearchParams({ type: 'found', q: foundInput.title, from: '2026-12-04T00:00:00Z', to: '2026-12-05T00:00:00Z' });
  const result = await request('posts?' + query, 200, { token: memberB });
  assert.deepEqual(result.items.map(item => item.postId), [found.postId]);
  query.set('q', foundInput.privateNote);
  assert.deepEqual((await request('posts?' + query, 200)).items, []);
});

test('UC13 · chi tiết công khai của A loại dữ liệu riêng và câu hỏi', async () => {
  const guest = await request('posts/' + found.postId, 200);
  assert.deepEqual(await request('posts/' + found.postId, 200, { token: memberB }), guest);
  assert.equal(guest.title, foundInput.title);
  for (const key of ['location', 'privateNote', 'verificationQuestions']) assert.ok(!(key in guest));
});

test('UC24 · kết quả công khai trỏ đúng ảnh dẫn xuất đã lưu', async () => {
  const post = await request('posts/' + found.postId, 200, { token: memberB });
  assert.deepEqual(post.photos.map(photo => photo.url), ['file:///synthetic-processed.jpg', 'file:///synthetic-processed-2.jpg']);
  await request('uploads/ready-photo', 404, { token: memberB });
});

test('UC14 · dữ liệu SQLite được đưa vào bộ chuyển tiếp ảnh tổng hợp', async t => {
  const post = await request('posts/' + found.postId, 200);
  const nativeShare = t.mock.fn();
  await share.createOfflinePostShare(async () => 'card', nativeShare)(post);
  assert.equal(nativeShare.mock.callCount(), 1);
  const [title, details, photos, card] = nativeShare.mock.calls[0].arguments;
  assert.equal(title, foundInput.title);
  assert.ok(!details.includes(foundInput.privateNote));
  assert.deepEqual(photos, ['file:///synthetic-processed.jpg', 'file:///synthetic-processed-2.jpg']);
  assert.equal(card, true);
});
