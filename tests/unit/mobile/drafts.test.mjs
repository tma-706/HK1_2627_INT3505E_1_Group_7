import assert from 'node:assert/strict';
import test from 'node:test';
import { attachDraftPhotos } from '../../../apps/mobile/src/features/posts/draft-photos.ts';
import { postTitle } from '../../../apps/mobile/src/features/posts/post-category.ts';
import { selectedDateTime } from '../../../apps/mobile/src/features/posts/post-time.ts';

test('retry skips an already attached upload and appends the remaining photos in order', async () => {
  const draft = { draftId: 'draft', photoUploadIds: ['a'] };
  const photos = ['a', 'b', 'c'].map(key => ({ key, remote: { grant: { uploadId: key } } }));
  const uploads = [], saved = [], completed = [];
  const api = {
    async uploadPhoto(id, photo) {
      assert.equal(id, draft.draftId);
      uploads.push(photo.key);
      return { uploadId: photo.key };
    },
    async update(id, patch) { return { draftId: id, ...patch }; },
  };
  const result = await attachDraftPhotos(api, new AbortController().signal, draft, photos,
    value => saved.push(value.photoUploadIds), photo => completed.push(photo.key));
  assert.deepEqual(uploads, ['b', 'c']);
  assert.deepEqual(saved, [['a', 'b'], ['a', 'b', 'c']]);
  assert.deepEqual(completed, ['a', 'b', 'c']);
  assert.deepEqual(result.photoUploadIds, ['a', 'b', 'c']);
});

test('cancellation during upload leaves the draft and pending queue untouched', async () => {
  const controller = new AbortController();
  const api = {
    async uploadPhoto() { controller.abort(); return { uploadId: 'a' }; },
    update: assert.fail,
  };
  await assert.rejects(attachDraftPhotos(api, controller.signal, { draftId: 'd', photoUploadIds: [] },
    [{ key: 'a' }], assert.fail, assert.fail), /Request cancelled/);
});

test('draft title respects custom text, existing titles and legacy document categories', () => {
  assert.equal(postTitle('other', 'Ô xanh'), 'Ô xanh');
  assert.equal(postTitle('wallet', '', { categoryId: 'wallet', title: 'Ví cũ' }), 'Ví cũ');
  assert.equal(postTitle('student_card', ''), postTitle('document_other', ''));
});

test('time selection requires both fields and keeps the selected day intact', () => {
  const day = new Date(2026, 3, 23);
  assert.equal(selectedDateTime({ day }), undefined);
  const result = selectedDateTime({ day, time: new Date(2025, 2, 1, 12, 30, 45) });
  assert.deepEqual(result, new Date(2026, 3, 23, 12, 30));
  assert.equal(day.getHours(), 0);
});
