import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const scriptUrl = new URL('../../../apps/core/dist/modules/posts/public-share-browser.js', import.meta.url);
// Execute the built browser entry point with isolated browser globals. Its empty export marks it as ESM.
const browserScript = new Script(readFileSync(scriptUrl, 'utf8').replace(/\bexport \{\};\s*$/, ''), {
  filename: fileURLToPath(scriptUrl),
});

const origin = 'https://gateway.example.test';
const sharePath = '/share/posts/found%20v%C3%AD%20%231';
const detailPath = '/api/v1/posts/found%20v%C3%AD%20%231';
const photoPath = detailPath + '/photos/photo-first';
const firstPhoto = { imageId: 'photo-first', url: origin + photoPath };
const secondPhoto = { imageId: 'photo-second', url: origin + detailPath + '/photos/photo-second' };
const post = {
  postId: 'found ví #1', type: 'found', status: 'open', visibility: 'visible',
  title: '<b>Ví xanh</b>', areaId: 'library', publicLocationLabel: 'Cổng phía bắc',
  occurredAt: '2026-12-01T18:05:00.000Z', photos: [],
  description: 'Extra description', author: { displayName: 'Extra author' }, privateNote: 'Extra private note',
};

class Element extends EventTarget {
  textContent = '';
  hidden = true;

  removeAttribute(name) {
    if (name === 'datetime') delete this.dateTime;
    else delete this[name];
  }
}

function setup(t, pathname = sharePath) {
  const elements = Object.fromEntries(
    ['status', 'retry', 'post', 'title', 'photo', 'place', 'occurred'].map(id => [id, new Element()]),
  );
  const window = new EventTarget();
  const requests = [];
  const timers = new Map();
  let nextTimer = 0;
  const createObjectURL = t.mock.fn(() => 'blob:public-photo');
  const revokeObjectURL = t.mock.fn();

  browserScript.runInNewContext({
    window, location: { origin, pathname }, document: { querySelector: selector => elements[selector.slice(1)] },
    AbortController, Blob, URL: { createObjectURL, revokeObjectURL },
    setTimeout(callback, milliseconds) {
      const id = ++nextTimer;
      timers.set(id, { callback, milliseconds });
      return id;
    },
    clearTimeout: id => timers.delete(id),
    fetch(path, options) {
      const { promise, resolve, reject } = Promise.withResolvers();
      requests.push({ path, options, resolve, reject });
      return promise;
    },
  });

  const retry = () => elements.retry.dispatchEvent(new Event('click'));
  const restored = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  const reply = async (index, response) => {
    requests[index].resolve(response);
    await settle();
  };
  return { elements, window, requests, timers, createObjectURL, revokeObjectURL, retry, restored, reply };
}

function assertRequest(request, path, accept) {
  assert.equal(request.path, path);
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.redirect, 'error');
  assert.deepEqual(Object.entries(request.options.headers), [['Accept', accept]]);
}

test('UC-14 browser renders four public fields and reads only the first processed photo', async t => {
  const { elements, requests, createObjectURL, reply } = setup(t);
  assert.equal(elements.status.textContent, 'Đang mở bài…');
  assertRequest(requests[0], detailPath, 'application/json');

  await reply(0, Response.json({ ...post, photos: [firstPhoto, secondPhoto] }));
  assert.equal(elements.post.hidden, false);
  assert.equal(elements.status.hidden, true);
  assert.equal(elements.title.textContent, post.title);
  assert.equal(elements.title.innerHTML, undefined);
  assert.equal(elements.place.textContent, 'Cổng phía bắc · Thư viện');
  assert.equal(elements.occurred.textContent, '01:05 · 02/12/2026');
  assert.equal(elements.occurred.dateTime, post.occurredAt);
  const pageText = Object.values(elements).map(element => element.textContent).join('\n');
  for (const value of [post.description, post.author.displayName, post.privateNote]) {
    assert.ok(!pageText.includes(value));
  }
  assert.equal(elements.photo.hidden, true);
  assert.equal(requests.length, 2);
  assertRequest(requests[1], photoPath, 'image/webp');
  assert.equal(requests[1].options.signal, requests[0].options.signal);

  await reply(1, new Response('processed bytes', { headers: { 'Content-Type': 'image/webp' } }));
  assert.equal(elements.photo.hidden, false);
  assert.equal(elements.photo.src, 'blob:public-photo');
  assert.equal(createObjectURL.mock.callCount(), 1);
  assert.equal(await createObjectURL.mock.calls[0].arguments[0].text(), 'processed bytes');
  assert.equal(requests.length, 2);
});

test('UC-14 browser keeps text when the first photo is absent, off-path or temporarily unavailable', async t => {
  const cases = [
    { photos: [] },
    { photos: [{ ...firstPhoto, url: 'https://other.example.test' + photoPath }] },
    { photos: [{ ...firstPhoto, url: origin + detailPath + '/photos/another-photo' }] },
    { photos: [firstPhoto], status: 503 },
    { photos: [firstPhoto], status: 200, contentType: 'image/png' },
  ];
  for (const { photos, status, contentType } of cases) {
    const { elements, requests, reply, createObjectURL } = setup(t);
    await reply(0, Response.json({ ...post, photos }));
    assert.equal(requests.length, status === undefined ? 1 : 2, JSON.stringify({ photos, status }));
    if (status !== undefined) {
      await reply(1, new Response(null, { status, headers: contentType ? { 'Content-Type': contentType } : {} }));
    }
    assert.equal(elements.post.hidden, false);
    assert.equal(elements.title.textContent, post.title);
    assert.equal(elements.photo.hidden, true);
    assert.equal(elements.retry.hidden, true);
    assert.equal(createObjectURL.mock.callCount(), 0);
  }
});

test('UC-14 browser rechecks a photo 404 and clears a post that became unavailable', async t => {
  const { elements, requests, reply } = setup(t);
  await reply(0, Response.json({ ...post, photos: [firstPhoto] }));
  assert.equal(elements.post.hidden, false);

  await reply(1, new Response(null, { status: 404 }));
  assertRequest(requests[2], detailPath, 'application/json');
  assert.ok(requests[0].options.signal.aborted);
  assert.equal(elements.post.hidden, true);
  assert.equal(elements.title.textContent, '');
  assert.equal(elements.occurred.dateTime, undefined);

  await reply(2, new Response(null, { status: 404 }));
  assert.equal(elements.status.textContent, 'Bài không còn khả dụng.');
  assert.equal(elements.retry.hidden, true);
  assert.equal(elements.post.hidden, true);
});

test('UC-14 browser limits photo 404 rechecks and keeps the latest public text', async t => {
  const { elements, requests, reply } = setup(t);
  await reply(0, Response.json({ ...post, photos: [firstPhoto] }));
  await reply(1, new Response(null, { status: 404 }));
  await reply(2, Response.json({ ...post, photos: [secondPhoto] }));
  await reply(3, new Response(null, { status: 404 }));
  await reply(4, Response.json({ ...post, title: 'Ví xanh đã cập nhật', photos: [secondPhoto] }));

  assert.deepEqual(requests.map(({ path }) => path), [detailPath, photoPath, detailPath,
    detailPath + '/photos/photo-second', detailPath]);
  assert.equal(elements.post.hidden, false);
  assert.equal(elements.title.textContent, 'Ví xanh đã cập nhật');
  assert.equal(elements.photo.hidden, true);
});

test('UC-14 browser rejects malformed paths locally and maps API 400 and 404 separately', async t => {
  for (const path of ['/share/posts', '/share/posts/', '/share/posts/a/b', '/share/posts/%ZZ', '/share/posts/a%2Fb']) {
    const { elements, requests } = setup(t, path);
    assert.equal(requests.length, 0, path);
    assert.equal(elements.status.textContent, 'Liên kết không hợp lệ.');
    assert.equal(elements.retry.hidden, true);
  }
  for (const [status, message] of [[400, 'Liên kết không hợp lệ.'], [404, 'Bài không còn khả dụng.']]) {
    const { elements, reply } = setup(t);
    await reply(0, new Response(null, { status }));
    assert.equal(elements.status.textContent, message);
    assert.equal(elements.retry.hidden, true);
    assert.equal(elements.post.hidden, true);
  }
});

test('UC-14 browser retries the same post after a 503, a network error or an invalid detail', async t => {
  const { elements, requests, retry, reply } = setup(t);
  await reply(0, new Response(null, { status: 503 }));
  assert.equal(elements.status.textContent, 'Chưa mở được bài.');
  assert.equal(elements.retry.hidden, false);

  retry();
  requests[1].reject(new TypeError('offline'));
  await settle();
  assert.equal(elements.retry.hidden, false);

  retry();
  await reply(2, Response.json({ ...post, postId: 'other' }));
  assert.equal(elements.post.hidden, true);
  assert.equal(elements.retry.hidden, false);

  retry();
  await reply(3, Response.json(post));
  assert.deepEqual(requests.map(({ path }) => path), Array(4).fill(detailPath));
  assert.equal(elements.post.hidden, false);
  assert.equal(elements.retry.hidden, true);
});

test('UC-14 browser ignores a late 404 from the timed-out request after retry succeeds', async t => {
  const { elements, requests, timers, retry, reply } = setup(t);
  const [deadline] = timers.values();
  assert.equal(deadline.milliseconds, 12_000);
  deadline.callback();
  assert.ok(requests[0].options.signal.aborted);
  assert.equal(elements.status.textContent, 'Chưa mở được bài.');
  assert.equal(elements.retry.hidden, false);

  retry();
  await reply(1, Response.json(post));
  await reply(0, new Response(null, { status: 404 }));
  assert.deepEqual(requests.map(({ path }) => path), [detailPath, detailPath]);
  assert.equal(elements.post.hidden, false);
  assert.equal(elements.title.textContent, post.title);
  assert.equal(elements.status.hidden, true);
  assert.equal(elements.retry.hidden, true);
  assert.equal(timers.size, 0);
});

test('UC-14 browser clears cached content on pagehide and rechecks availability on restoration', async t => {
  const { elements, window, requests, revokeObjectURL, restored, reply } = setup(t);
  await reply(0, Response.json({ ...post, photos: [firstPhoto] }));
  await reply(1, new Response('processed bytes', { headers: { 'Content-Type': 'image/webp' } }));
  assert.equal(elements.photo.hidden, false);

  window.dispatchEvent(new Event('pagehide'));
  assert.ok(requests[0].options.signal.aborted);
  assert.equal(elements.post.hidden, true);
  assert.equal(elements.title.textContent, '');
  assert.equal(elements.photo.src, undefined);
  assert.equal(revokeObjectURL.mock.callCount(), 1);
  assert.equal(revokeObjectURL.mock.calls[0].arguments[0], 'blob:public-photo');

  restored();
  assertRequest(requests[2], detailPath, 'application/json');
  await reply(2, new Response(null, { status: 404 }));
  assert.equal(elements.status.textContent, 'Bài không còn khả dụng.');
  assert.equal(elements.post.hidden, true);
});

test('UC-14 browser starts as an ES module and hides an image on a rendering error', async t => {
  const ids = ['status', 'retry', 'post', 'title', 'photo', 'place', 'occurred'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  const globals = {
    document: { querySelector: selector => elements[selector.slice(1)] },
    location: { origin, pathname: '/invalid' },
    window: new EventTarget(),
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  await import(scriptUrl.href);
  assert.equal(elements.status.textContent, 'Liên kết không hợp lệ.');
  elements.photo.hidden = false;
  elements.photo.dispatchEvent(new Event('error'));
  assert.equal(elements.photo.hidden, true);
});
