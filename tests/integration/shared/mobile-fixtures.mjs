import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const mobile = new URL('../../../apps/mobile/', import.meta.url);
const fixture = new URL('../mobile-native-fixture.mjs', import.meta.url).href;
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
export const userA = { email: 'alice@example.test', password };
export const userB = { email: 'bob@example.test', password };
const date = '2026-12-04T08:00:00Z';
const center = { latitude: 21.037, longitude: 105.782 };
export const lostInput = { type: 'lost', title: 'Ví thử bị mất', description: 'Chi tiết riêng của bài báo mất.',
  occurredAt: date, location: { kind: 'circle', center, radiusM: 60 } };
export const foundInput = { type: 'found', title: 'Ví thử được nhặt', description: 'Ví ở gần thư viện. Email bob@example.test',
  occurredAt: date, location: { kind: 'point', point: center }, privateNote: 'Ghi chú chỉ cho A', custody: 'heldByFinder' };

export async function request(path, expected, { method = 'GET', token, body } = {}) {
  const response = await identity.gatewayFetch(identity.gateway(path), {
    method, headers: token ? { Authorization: 'Bearer ' + token } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  return response.status === 204 ? undefined : response.json();
}

export const action = (path, expected, token, body, method = 'POST') => request(path, expected, { method, token, body });
export async function login(user) {
  const result = await identity.login(user, new AbortController().signal);
  assert.equal(result.response.status, 200);
  assert.equal(result.session.role, 'member');
  return result.session.accessToken;
}

export { identity, storage, share, drafts, profile, images, photoUri, native, expoForm, expoEncoder };

export async function member(user) {
  assert.equal((await identity.register(user, new AbortController().signal)).status, 201);
  return login(user);
}

export async function prepareFoundDraft(owner) {
  const draft = await action('post-drafts', 201, owner, foundInput);
  const path = 'post-drafts/' + draft.draftId;
  await action(path + '/verification-questions', 200, owner, { questions: ['?'] }, 'PUT');
  return path;
}

export async function publishLost(owner) {
  const draft = await action('post-drafts', 201, owner, lostInput);
  return action('post-drafts/' + draft.draftId + '/publications', 201, owner, {});
}

export async function prepareFoundPublication(owner, draftPath) {
  const { accountId } = await request('me/profile', 200, { token: owner });
  const draftId = draftPath.split('/')[1];
  // These files represent renditions already produced by the native image adapter.
  storage.offlineDb().runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, 1)', 'ready-photo', accountId, draftId,
    'file:///synthetic-original.jpg', 'file:///synthetic-processed.jpg');
  storage.offlineDb().runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, 1)', 'ready-photo-2', accountId, draftId,
    'file:///synthetic-original-2.jpg', 'file:///synthetic-processed-2.jpg');
  await action(draftPath, 200, owner, { photoUploadIds: ['ready-photo', 'ready-photo-2'] }, 'PATCH');
  return action(draftPath + '/text-redaction-reviews', 201, owner,
    { title: foundInput.title, description: foundInput.description });
}

export async function publishFound(owner) {
  const draftPath = await prepareFoundDraft(owner);
  const review = await prepareFoundPublication(owner, draftPath);
  return action(draftPath + '/publications', 201, owner, { textReviewId: review.reviewId });
}
