import type { Draft, DraftUpdate, FoundInput, LostInput, postDraftApi } from './post-draft-api';

export type DraftPhoto = { uri: string; key: string };
export type DraftWrite = { draftId?: string; create: FoundInput | LostInput; update: DraftUpdate; onSaved: (draft: Draft) => void };

export async function savePostDraft(
  api: Pick<ReturnType<typeof postDraftApi>, 'create' | 'update' | 'uploadPhoto'>,
  signal: AbortSignal,
  { draftId, create, update, onSaved }: DraftWrite,
  photos: readonly DraftPhoto[],
  onAttached: (key: string) => void,
  onRejected: (key: string) => never,
) {
  signal.throwIfAborted();
  let saved = draftId ? await api.update(draftId, update) : await api.create(create);
  signal.throwIfAborted();
  onSaved(saved);
  for (const { uri, key } of photos) {
    const photo = await api.uploadPhoto(saved.draftId, uri);
    signal.throwIfAborted();
    if (photo.status === 'expired' || photo.status === 'failed' || photo.status === 'rejected') onRejected(key);
    if (!saved.photoUploadIds.includes(photo.uploadId)) {
      saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
      signal.throwIfAborted();
      onSaved(saved);
    }
    onAttached(key);
  }
  return saved;
}
