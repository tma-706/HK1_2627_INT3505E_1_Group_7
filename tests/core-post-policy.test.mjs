import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  draftFields, maskText, publishableText, verificationTexts,
} from '../apps/core/dist/modules/posts/draft-policy.js';
import {
  replacePublishedQuestions, requireEditableQuestions,
} from '../apps/core/dist/modules/posts/published-questions.js';
import { readPublishedPostLocation } from '../apps/core/dist/modules/posts/published-post-location.js';

const point = { latitude: 21.037, longitude: 105.782 };
const found = {
  type: 'found', title: 'Chiếc ví nhỏ', description: 'Một chiếc ví được tìm thấy ở thư viện.',
  occurredAt: '2026-12-01T10:00:00+07:00', custody: 'heldByFinder',
  location: { kind: 'point', point },
};

test('UC05/06 draft type cannot change and a patch keeps omitted fields', () => {
  const draft = draftFields(found);
  assert.deepEqual(draftFields({ title: 'Một chiếc ví' }, draft), { ...draft, title: 'Một chiếc ví' });
  assert.throws(() => draftFields({ type: 'lost' }, draft), { status: 400 });
  assert.equal(draft.occurred_at.toISOString(), '2026-12-01T03:00:00.000Z');
});

test('UC05 Lost rejects Found-only custody and private note', () => {
  const { custody, location, ...shared } = found;
  const lost = { ...shared, type: 'lost' };
  assert.equal(draftFields(lost).custody, null);
  for (const fields of [{ custody }, { privateNote: 'synthetic note' }]) {
    assert.throws(() => draftFields({ ...lost, ...fields }), { status: 400 });
  }
});

test('UC05/06 photo selection allows five unique uploads and rejects duplicates or a sixth', () => {
  const ids = ['one', 'two', 'three', 'four', 'five'];
  assert.deepEqual(draftFields({ ...found, photoUploadIds: ids }).photo_ids, ids);
  for (const photoUploadIds of [[...ids, 'six'], ['one', 'one'], [''], [null]]) {
    assert.throws(() => draftFields({ ...found, photoUploadIds }), { field: 'photoUploadIds', code: 'INVALID_PHOTOS' });
  }
});

test('UC06 public-text review rejects contact data and accepts the redacted text', () => {
  const description = 'Liên hệ test@example.test hoặc https://example.test và số 090 123 4567.';
  assert.equal(publishableText(found.title, description), false);
  const redacted = maskText(description);
  assert.equal(redacted, 'Liên hệ [đã che] hoặc [đã che] và số [đã che].');
  assert.equal(publishableText(found.title, redacted), true);
});

test('UC07 verification accepts one to three questions at the Unicode length bounds', () => {
  const minimum = 'ộ'.repeat(10);
  const maximum = '🧪'.repeat(200);
  assert.deepEqual(verificationTexts({ questions: [minimum] }), [minimum]);
  assert.deepEqual(verificationTexts({ questions: [minimum, maximum, minimum] }), [minimum, maximum, minimum]);
});

test('UC07 rejects invalid counts, lengths, whitespace and supplied answers', () => {
  for (const questions of [[], ['a', 'b', 'c', 'd']]) {
    assert.throws(() => verificationTexts({ questions }), { status: 400, code: 'INVALID_COUNT' });
  }
  for (const text of ['ộ'.repeat(9), '🧪'.repeat(201), ' '.repeat(20), 'A legitimate\0 question']) {
    assert.throws(() => verificationTexts({ questions: [text] }), { status: 400, code: 'INVALID_LENGTH' });
  }
  assert.throws(() => verificationTexts({ questions: ['Câu hỏi hợp lệ?'], correctAnswer: 'fixture' }), { status: 400 });
});

test('UC07 published edit requires no first claim and a resolved claim history', () => {
  const post = { first_claim_at: null, verification_history_unresolved: false };
  assert.doesNotThrow(() => requireEditableQuestions(post));
  assert.throws(() => requireEditableQuestions({ ...post, first_claim_at: new Date('2026-12-01') }),
    { status: 409, code: 'VERIFICATION_QUESTIONS_LOCKED' });
  assert.throws(() => requireEditableQuestions({ ...post, verification_history_unresolved: true }), { status: 409 });
});

test('UC07 identical replacement keeps IDs without writing a new revision', async () => {
  const existing = [{ questionId: 'old-id', text: 'Câu hỏi thứ nhất?' }];
  let calls = 0;
  const client = { async query() { calls += 1; return { rows: existing }; } };
  assert.deepEqual(await replacePublishedQuestions(client, 'found-id', [existing[0].text]), existing);
  assert.equal(calls, 1);
});

test('UC07 replacing questions retains unchanged IDs and assigns a new ID to changed text', async () => {
  const existing = [{ questionId: 'a', text: 'Câu hỏi thứ nhất?' }, { questionId: 'b', text: 'Câu hỏi thứ hai?' }];
  const added = 'Ví có dấu hiệu riêng nào?';
  const writes = [];
  const client = { async query(sql, params) {
    if (sql.trimStart().startsWith('SELECT')) return { rows: existing };
    writes.push(params);
    return { rows: [] };
  } };
  const result = await replacePublishedQuestions(client, 'found-id', [existing[1].text, added]);
  assert.deepEqual(result[0], existing[1]);
  assert.equal(result[1].text, added);
  assert.ok(result[1].questionId && !existing.some(item => item.questionId === result[1].questionId));
  assert.deepEqual(writes.slice(1, -1), [
    ['found-id', 1, 'b', existing[1].text], ['found-id', 2, result[1].questionId, added],
  ]);
});

test('UC08 private location distinguishes a missing post, a legacy post and both location shapes', async () => {
  const lookup = rows => readPublishedPostLocation({ async query(_, params) {
    assert.deepEqual(params, ['post-id', 'author-id']);
    return { rows };
  } }, 'author-id', 'post-id');
  assert.equal(await lookup([]), undefined);
  assert.deepEqual(await lookup([{ latitude: null, longitude: null, radius_m: null }]), { location: null });
  const row = { latitude: point.latitude, longitude: point.longitude, radius_m: null };
  assert.deepEqual(await lookup([row]), { location: { kind: 'point', point } });
  assert.deepEqual(await lookup([{ ...row, radius_m: 60 }]), {
    location: { kind: 'circle', center: point, radiusM: 60 },
  });
});
