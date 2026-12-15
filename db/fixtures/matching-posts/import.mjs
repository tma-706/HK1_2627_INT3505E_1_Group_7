import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { draftFields, verificationTexts } from '../../../apps/core/dist/modules/posts/draft-policy.js';

const { values } = parseArgs({ options: {
  apply: { type: 'boolean' },
  case: { type: 'string' },
  state: { type: 'string', default: '.local/matching-post-seed-state.json' },
} });
const manifest = JSON.parse(readFileSync(new URL('./posts.json', import.meta.url), 'utf8'));
const credits = JSON.parse(readFileSync(new URL('./image-credits.json', import.meta.url), 'utf8'));
const selected = values.case ? manifest.posts.filter(post => post.cases.includes(values.case)) : manifest.posts;
assert.ok(selected.length, `Unknown case: ${values.case}`);

const assets = new Map();
for (const post of selected) {
  const draft = draftFields(post.draft);
  assert.ok(draft.location, `Missing location: ${post.id}`);
  if (draft.type === 'found') {
    verificationTexts({ questions: post.verificationQuestions });
    assert.ok(post.image, `Missing Found photo: ${post.id}`);
  }
  if (!post.image || assets.has(post.image)) continue;
  assert.equal(post.image, 'images/' + basename(post.image));
  assert.ok(credits[post.image], `Missing image credit: ${post.image}`);
  const bytes = readFileSync(new URL(post.image, import.meta.url));
  assert.ok(bytes.length > 3 && bytes.length <= 10_000_000 &&
    bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), `Invalid JPEG: ${post.image}`);
  assets.set(post.image, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
}

const foundCount = selected.filter(post => post.draft.type === 'found').length;
console.log(`Validated ${selected.length} posts (${selected.length - foundCount} Lost, ${foundCount} Found), ${assets.size} images.`);

if (values.apply) await apply();

function validateOrigin(value) {
  assert.ok(value, 'Set LF_SEED_CORE_ORIGIN before applying the dataset');
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  assert.ok(url.protocol === 'https:' || (loopback && url.protocol === 'http:'), 'Use an HTTPS Core origin or local HTTP');
  assert.equal(url.href, url.origin + '/', 'Expected Core origin without credentials, path or query');
  return url.origin;
}

async function request(origin, token, path, method = 'GET', body, headers = {}) {
  const response = await fetch(origin + '/api/v1/' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(25_000),
    headers: {
      authorization: 'Bearer ' + token,
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const code = result?.errors?.map(error => error.code).filter(Boolean).join(', ') || result?.code;
    throw new Error(`${method} ${path} failed with HTTP ${response.status}${code ? ' (' + code + ')' : ''}`);
  }
  return result;
}

function recentShift() {
  const dayMs = 86_400_000;
  const vietnamOffset = 7 * 3_600_000;
  const localDay = instant => Math.floor((instant + vietnamOffset) / dayMs);
  const latest = Math.max(...manifest.posts.map(({ draft }) => Date.parse(draft.occurredUntil ?? draft.occurredAt)));
  return (localDay(Date.now()) - 1 - localDay(latest)) * dayMs;
}

async function attachPhoto(origin, token, draftPath, post, draft, entry, save) {
  if (draft.photoUploadIds.length) return draft;
  const requestPost = (path, method, body, headers) => request(origin, token, path, method, body, headers);
  const image = assets.get(post.image);
  let status = entry.photoId ? await requestPost('uploads/' + entry.photoId) : undefined;
  const unusable = ['expired', 'failed', 'rejected'];
  if (status && unusable.includes(status.status)) {
    delete entry.photoId;
    delete entry.uploadKey;
    status = undefined;
    save();
  }
  if (!status || status.status === 'pendingUpload') {
    entry.uploadKey ??= randomUUID();
    save();
    const grant = await requestPost(draftPath + '/uploads', 'POST', {
      contentType: 'image/jpeg', sizeBytes: image.bytes.length, sha256: image.sha256,
    }, { 'Idempotency-Key': entry.uploadKey });
    entry.photoId = grant.uploadId;
    save();
    const upload = new URL(grant.uploadUrl);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(upload.hostname);
    assert.ok(grant.method === 'POST' && !upload.username && !upload.password &&
      (upload.protocol === 'https:' || (local && upload.protocol === 'http:')), 'Invalid image upload grant');
    const form = new FormData();
    for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
    form.append('file', new Blob([image.bytes], { type: 'image/jpeg' }), basename(post.image));
    const response = await fetch(upload, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(45_000) });
    if (!response.ok) throw new Error(`Image upload failed with HTTP ${response.status}`);
    const objectVersion = response.headers.get('x-amz-version-id');
    status = await requestPost('uploads/' + entry.photoId + '/confirmations', 'POST', objectVersion ? { objectVersion } : {});
  }
  for (let attempt = 0; status.status === 'processing' && attempt < 60; attempt++) {
    await delay(1000);
    status = await requestPost('uploads/' + entry.photoId);
  }
  assert.equal(status.status, 'ready', `Photo ${entry.photoId} is ${status.status}. Check the Core image worker.`);
  return requestPost(draftPath, 'PATCH', { photoUploadIds: [entry.photoId] });
}

async function apply() {
  const origin = validateOrigin(process.env.LF_SEED_CORE_ORIGIN);
  const tokens = { lost: process.env.LF_SEED_LOST_TOKEN, found: process.env.LF_SEED_FOUND_TOKEN };
  assert.ok(tokens.lost && tokens.found && tokens.lost !== tokens.found, 'Provide tokens for two separate demo accounts');
  const [owner, finder] = await Promise.all([
    request(origin, tokens.lost, 'me/profile'), request(origin, tokens.found, 'me/profile'),
  ]);
  assert.ok(owner.accountId && finder.accountId && owner.accountId !== finder.accountId, 'Lost and Found must have different authors');
  const statePath = resolve(values.state);
  mkdirSync(dirname(statePath), { recursive: true });
  const lock = statePath + '.lock';
  const lockFd = openSync(lock, 'wx');
  try {
    const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8'))
      : { origin, ownerId: owner.accountId, finderId: finder.accountId, shiftMs: recentShift(), posts: {} };
    assert.equal(state.origin, origin, 'Use a different --state file for a different Core origin');
    assert.equal(state.ownerId, owner.accountId, 'The state file belongs to another Lost account');
    assert.equal(state.finderId, finder.accountId, 'The state file belongs to another Found account');
    const save = () => {
      writeFileSync(statePath + '.tmp', JSON.stringify(state, null, 2) + '\n');
      renameSync(statePath + '.tmp', statePath);
    };
    const shift = time => new Date(Date.parse(time) + state.shiftMs).toISOString();
    // Publish Found first so the Lost event can rank the whole sample gallery.
    const ordered = [...selected.filter(post => post.draft.type === 'found'), ...selected.filter(post => post.draft.type === 'lost')];
    for (const post of ordered) {
      const entry = state.posts[post.id] ??= {};
      if (entry.postId) {
        console.log(`${post.id} already published as ${entry.postId}`);
        continue;
      }
      try {
        const token = tokens[post.draft.type];
        const call = (path, method, body) => request(origin, token, path, method, body);
        // Persist the draft so subsequent runs cannot publish a second copy of it.
        if (!entry.draftId) {
          const draft = await call('post-drafts', 'POST', {
            ...post.draft,
            occurredAt: shift(post.draft.occurredAt),
            ...(post.draft.occurredUntil && { occurredUntil: shift(post.draft.occurredUntil) }),
          });
          entry.draftId = draft.draftId;
          save();
        }
        const draftPath = 'post-drafts/' + entry.draftId;
        let draft = await call(draftPath);
        if (post.image) draft = await attachPhoto(origin, token, draftPath, post, draft, entry, save);
        const publication = {};
        if (post.draft.type === 'found') {
          await call(draftPath + '/verification-questions', 'PUT', { questions: post.verificationQuestions });
          const review = await call(draftPath + '/text-redaction-reviews', 'POST',
            { title: draft.title, description: draft.description });
          assert.equal(review.publishable, true, 'Core rejected the text review');
          publication.textReviewId = review.reviewId;
        }
        const published = await call(draftPath + '/publications', 'POST', publication);
        entry.postId = published.postId;
        save();
        console.log(`${post.id} -> ${published.postId}`);
      } catch (error) {
        throw new Error(`${post.id} (draft ${entry.draftId ?? 'pending'}): ${error.message}`, { cause: error });
      }
    }
  } finally {
    closeSync(lockFd);
    unlinkSync(lock);
  }
}