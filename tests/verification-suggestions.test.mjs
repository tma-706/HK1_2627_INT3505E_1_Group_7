import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import { DraftError } from '../apps/core/dist/modules/posts/draft-policy.js';
import { verificationSuggestions } from '../apps/core/dist/modules/posts/verification-suggestions.js';

const token = 'a'.repeat(43);
const headers = { authorization: 'Bearer ' + token };
const aiQuestions = ['Bên trong ví có đường chỉ màu gì?', 'Móc khóa có dấu hiệu riêng nào?', 'Có vết xước ở góc nào của ví?'];

async function setup(t, provider, image) {
  const app = Fastify();
  t.after(() => app.close());
  let authorized = true, locked = false, revision = '1';
  const identity = { async withSession(bearer, _write, action) {
    if (!authorized || bearer !== token) return { status: 'invalidSession' };
    return { status: 'allowed', value: await action({}, { account_id: 'owner' }, {}, new Date()) };
  } };
  app.post('/suggestions', verificationSuggestions(identity, async () => {
    if (locked) throw new DraftError(409, undefined, 'VERIFICATION_QUESTIONS_LOCKED');
    return { revision, input: { description: 'Chiếc ví được thấy ở thư viện.', renditionKeys: image ? ['rendition.webp'] : [] } };
  }, provider, { async readAvatar(key) {
    assert.equal(key, 'rendition.webp');
    return image;
  } }));
  return {
    request: () => app.inject({ method: 'POST', url: '/suggestions', headers }),
    advance: () => { revision = '2'; },
    revoke: () => { authorized = false; },
    lock: () => { locked = true; },
  };
}

test('fallback returns suggestions without caching or writing', async t => {
  const { request } = await setup(t, async () => { throw new Error('Provider unavailable'); });
  const reply = await request();
  assert.equal(reply.statusCode, 200);
  assert.equal(reply.headers['cache-control'], 'no-store');
  assert.equal(reply.json().source, 'categoryTemplate');
  assert.equal(reply.json().questions.length, 3);
});

test('provider receives only the processed description and masked image bytes', async t => {
  const image = Buffer.from('synthetic-masked-webp');
  const { request } = await setup(t, async input => {
    assert.deepEqual(input, { description: 'Chiếc ví được thấy ở thư viện.', images: [image] });
    return aiQuestions;
  }, image);
  assert.deepEqual((await request()).json(), { source: 'ai', questions: aiQuestions });
});

test('uses fallback even if the provider ignores cancellation', async t => {
  const { request } = await setup(t, () => new Promise(() => {}));
  const response = await request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().source, 'categoryTemplate');
});

for (const [change, status, code] of [
  ['advance', 409, 'STATE_CONFLICT'],
  ['lock', 409, 'VERIFICATION_QUESTIONS_LOCKED'],
  ['revoke', 401, 'SESSION_INVALID'],
]) {
  test(`does not return stale suggestions after ${change}`, async t => {
    let started, finish;
    const providerStarted = new Promise(resolve => { started = resolve; });
    const providerReply = new Promise(resolve => { finish = resolve; });
    const actions = await setup(t, async () => { started(); return providerReply; });
    const reply = actions.request();
    const result = reply.then(value => value);
    await providerStarted;
    actions[change]();
    finish(aiQuestions);
    const response = await result;
    assert.equal(response.statusCode, status);
    assert.equal(response.json().code, code);
  });
}
