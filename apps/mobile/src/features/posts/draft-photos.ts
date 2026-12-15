import type { PendingPhoto } from '../media/image-upload';
import type { Draft, postDraftApi } from './post-draft-api';

type PhotoApi = Pick<ReturnType<typeof postDraftApi>, 'uploadPhoto' | 'update'>;
type DocumentPhotoApi = Pick<ReturnType<typeof postDraftApi>, 'photo' | 'redactPhoto'>;

export function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Request cancelled');
}

// A previous PATCH may have committed before the client lost its response.
export async function attachDraftPhotos(api: PhotoApi, signal: AbortSignal, draft: Draft,
  photos: PendingPhoto[], remember: (draft: Draft) => void, attached: (photo: PendingPhoto) => void) {
  let saved = draft;
  for (const pending of photos) {
    checkActive(signal);
    const knownUpload = pending.remote?.grant.uploadId;
    if (!knownUpload || !saved.photoUploadIds.includes(knownUpload)) {
      const photo = await api.uploadPhoto(saved.draftId, pending);
      checkActive(signal);
      saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
      checkActive(signal);
      remember(saved);
    }
    attached(pending);
  }
  return saved;
}

export async function startDocumentPhotoRedactions(api: DocumentPhotoApi, ids: string[]) {
  const photos = await Promise.all(ids.map(id => api.photo(id)));
  return Promise.all(photos.map(async photo => {
    if (photo.documentProcessing || (photo.status !== 'processing' && photo.status !== 'ready')) return photo;
    // The preview polls the job and offers a retry if the request did not reach the server.
    const documentProcessing = await api.redactPhoto(photo.uploadId).catch(() => null);
    return { ...photo, documentProcessing };
  }));
}
