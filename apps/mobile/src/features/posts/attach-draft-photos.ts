import type { PendingPhoto } from '../../api/image-upload';
import type { Draft, postDraftApi } from './post-draft-api';

export async function attachDraftPhotos(
  api: Pick<ReturnType<typeof postDraftApi>, 'uploadPhoto' | 'update'>,
  signal: AbortSignal,
  draft: Draft,
  photos: readonly PendingPhoto[],
  remember: (saved: Draft) => void,
  onAttached: (photo: PendingPhoto) => void,
) {
  let saved = draft;
  for (const pending of photos) {
    signal.throwIfAborted();
    const knownUpload = pending.remote?.grant.uploadId;
    if (!knownUpload || !saved.photoUploadIds.includes(knownUpload)) {
      const photo = await api.uploadPhoto(saved.draftId, pending);
      signal.throwIfAborted();
      saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
      signal.throwIfAborted();
      remember(saved);
    }
    onAttached(pending);
  }
  return saved;
}
