import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';

const mobile = new URL('../../apps/mobile/', import.meta.url);
const fixture = new URL('./mobile-native-fixture.mjs', import.meta.url).href;
const bridges = new Set(['expo', 'expo-crypto', 'expo-sqlite', 'expo-file-system', 'expo-image-manipulator']);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(mobile.href)) {
      if (bridges.has(specifier)) return nextResolve(fixture, context);
      if (specifier.startsWith('.') && existsSync(new URL(specifier + '.ts', context.parentURL))) {
        return nextResolve(new URL(specifier + '.ts', context.parentURL).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(mobile.href) && url.endsWith('.ts')) {
      return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText };
    }
    return nextLoad(url, context);
  },
});
const [identity, adapter, storage, share] = await Promise.all(
  ['identity-api.ts', 'offline/api.ts', 'offline/storage.ts', 'offline/share-post.ts'].map(path => import(new URL(path, mobile).href)),
).finally(() => hooks.deregister());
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

test('UC06 · bài Found cần ảnh sẵn sàng và bản xem trước', async () => {
  const missing = await action(draftPath + '/publications', 422, owner, {});
  assert.equal(missing.code, 'PHOTO_REQUIRED');
  const own = await request('me/profile', 200, { token: owner });
  const draftId = draftPath.split('/')[1];
  // Seed the state returned by the native image adapter; this verifies SQLite publication.
  storage.offlineDb().runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, 1)', 'ready-photo', own.accountId, draftId,
    'file:///synthetic-original.jpg', 'file:///synthetic-processed.jpg');
  await action(draftPath, 200, owner, { photoUploadIds: ['ready-photo'] }, 'PATCH');
  const review = await action(draftPath + '/text-redaction-reviews', 201, owner,
    { title: foundInput.title, description: foundInput.description });
  found = await action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
  assert.equal(found.status, 'open');
  assert.equal(found.photos[0].url, 'file:///synthetic-processed.jpg');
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
  assert.deepEqual(post.photos.map(photo => photo.url), ['file:///synthetic-processed.jpg']);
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
  assert.deepEqual(photos, ['file:///synthetic-processed.jpg']);
  assert.equal(card, true);
});
