import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configuredDocumentMatcher, documentMatcherVersion } from '../../../apps/core/dist/modules/documents/providers.js';

function configuration(t) {
  const before = { url: process.env.LF_MATCHING_SERVICE_URL, token: process.env.LF_INTERNAL_SERVICE_TOKEN };
  process.env.LF_MATCHING_SERVICE_URL = 'https://matching.test';
  process.env.LF_INTERNAL_SERVICE_TOKEN = 'x'.repeat(40);
  t.after(() => {
    for (const [key, value] of [['LF_MATCHING_SERVICE_URL', before.url], ['LF_INTERNAL_SERVICE_TOKEN', before.token]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
}

test('multi-image profiles retain the last document after the old thirty-card boundary', async t => {
  configuration(t);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const input = JSON.parse(options.body);
    assert.equal(input.documents.length, 40);
    return Response.json({ matcherVersion: documentMatcherVersion, state: 'ready',
      profiles: input.documents.map(d => ({ documentId: d.id, categoryId: 'student_card', fields: { holderName: 'Demo Person' } })) });
  });
  const result = await configuredDocumentMatcher().profiles({ categoryId: 'student_card', title: '', description: '',
    documentDetails: {}, documents: Array.from({ length: 40 }, (_, i) => ({ id: 'image:' + i, full_text: 'Họ tên: Demo Person' })) });
  assert.equal(result.profiles.length, 40);
  assert.equal(result.profiles[39].documentId, 'image:39');
});

test('ranking batches large profile sets and returns one best result for each post', async t => {
  configuration(t);
  const seenQuery = new Set(), seenCandidate = new Set();
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const input = JSON.parse(options.body);
    assert.ok(input.query.profiles.length <= 31);
    assert.ok(input.candidates.length <= 100);
    input.query.profiles.forEach(p => seenQuery.add(p.fields.holderName));
    const items = input.candidates.map(c => {
      assert.ok(c.profiles.length <= 31);
      c.profiles.forEach(p => seenCandidate.add(p.fields.holderName));
      const hit = input.query.profiles.some(p => p.fields.holderName === 'q69') && c.profiles.some(p => p.fields.holderName === 'c79');
      return { otherPostId: c.postId, score: hit ? 100 : 50, evidenceLevel: hit ? 'strong' : 'weak',
        matchedFields: ['holderName'], conflictingFields: [], matcherVersion: documentMatcherVersion };
    });
    return Response.json({ items, matcherVersion: documentMatcherVersion });
  });
  const post = (postId, type, prefix, count) => ({ postId, type, categoryId: 'student_card',
    profiles: Array.from({ length: count }, (_, i) => ({ fields: { holderName: prefix + i } })) });
  const result = await configuredDocumentMatcher().rank(post('q', 'lost', 'q', 70), [post('c', 'found', 'c', 80)]);
  assert.equal(seenQuery.size, 70); assert.equal(seenCandidate.size, 80);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].score, 100);
  assert.equal(result.items[0].evidenceLevel, 'strong');
});
