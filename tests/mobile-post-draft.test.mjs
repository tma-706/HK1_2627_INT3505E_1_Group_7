import assert from 'node:assert/strict';
import test from 'node:test';
import { savePostDraft } from '../apps/mobile/src/features/posts/save-post-draft.ts';

const photos = [
  { key: 'first', uri: 'file:///first.jpg' },
  { key: 'second', uri: 'file:///second.jpg' },
];

const create = { type: 'lost', title: 'Ví', description: 'Ví vải màu xanh', occurredAt: '2026-12-07T06:30:00Z' };
const update = { title: create.title, location: null };
const draft = { draftId: 'draft-1', photoUploadIds: [] };
const unexpected = () => assert.fail('Unexpected draft operation');

test('Mobile keeps earlier attachments and consumes a queued image only after the draft records it', async () => {
  const signal = new AbortController().signal;
  const events = [];
  const failure = new Error('The second attachment did not save.');
  const api = {
    async create(input) {
      assert.deepEqual(input, create);
      return draft;
    },
    async update(id, patch) {
      assert.equal(id, draft.draftId);
      if (patch.photoUploadIds.length === 2) throw failure;
      return { ...draft, ...patch };
    },
    async uploadPhoto(id, uri) {
      assert.equal(id, draft.draftId);
      return { uploadId: uri.endsWith('first.jpg') ? 'upload-1' : 'upload-2', status: 'processing' };
    },
  };
  const write = { create, update, onSaved: saved => events.push(saved.photoUploadIds) };
  await assert.rejects(
    savePostDraft(api, signal, write, photos, key => events.push(key), unexpected),
    error => error === failure,
  );
  assert.deepEqual(events, [[], ['upload-1'], 'first']);
});

test('Mobile stops before attaching a late upload if the draft operation was cancelled', async () => {
  const controller = new AbortController();
  const api = {
    create: unexpected,
    async update(id, patch) {
      assert.equal(id, draft.draftId);
      assert.deepEqual(patch, update);
      return draft;
    },
    async uploadPhoto() {
      controller.abort();
      return { uploadId: 'upload-1', status: 'ready' };
    },
  };
  const events = [];
  const write = { create, update, draftId: draft.draftId, onSaved: saved => events.push(saved.draftId) };
  await assert.rejects(
    savePostDraft(api, controller.signal, write, photos, unexpected, unexpected),
    { name: 'AbortError' },
  );
  assert.deepEqual(events, [draft.draftId]);
});

test('Mobile reports a rejected upload without attaching or consuming the queued image', async () => {
  const reason = new Error('Rejected image.');
  const api = {
    create: async () => draft,
    update: unexpected,
    uploadPhoto: async () => ({ uploadId: 'upload-1', status: 'rejected' }),
  };
  const write = { create, update, onSaved: () => {} };
  await assert.rejects(
    savePostDraft(api, new AbortController().signal, write, photos, unexpected, key => {
      assert.equal(key, 'first');
      throw reason;
    }),
    error => error === reason,
  );
});
