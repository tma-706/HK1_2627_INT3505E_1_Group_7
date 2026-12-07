import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { PostDraftError, type postDraftApi } from './post-draft-api';
import { savePostDraft, type DraftPhoto, type DraftWrite } from './save-post-draft';

export const maxDraftPhotos = 5;

export function useDraftPhotos(savedPhotoCount: number) {
  const [pendingPhotos, setPendingPhotos] = useState<DraftPhoto[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photoCount = savedPhotoCount + pendingPhotos.length;

  async function pickPhotos() {
    const remaining = maxDraftPhotos - photoCount;
    if (pickingPhotos || remaining <= 0) return;
    setPickingPhotos(true);
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: remaining > 1,
        orderedSelection: remaining > 1, selectionLimit: remaining });
      if (result.canceled) return;
      const selected = result.assets.map(({ uri }) => ({ uri, key: randomUUID() }));
      setPendingPhotos(items => {
        const used = new Set(items.map(item => item.uri));
        return [...items, ...selected.filter(({ uri }) => {
          if (used.has(uri)) return false;
          used.add(uri);
          return true;
        }).slice(0, remaining)];
      });
    } finally {
      setPickingPhotos(false);
    }
  }

  function removePendingPhoto(key: string) {
    setPendingPhotos(items => items.filter(item => item.key !== key));
  }

  function saveWithPhotos(api: ReturnType<typeof postDraftApi>, signal: AbortSignal, write: DraftWrite, rejectedMessage?: string) {
    return savePostDraft(api, signal, write, pendingPhotos, removePendingPhoto, key => {
      const nextKey = randomUUID();
      setPendingPhotos(items => items.map(item => item.key === key ? { ...item, key: nextKey } : item));
      throw new PostDraftError(422, 'photos', rejectedMessage);
    });
  }

  return { pendingPhotos, pickingPhotos, photoCount, pickPhotos, removePendingPhoto, saveWithPhotos,
    clearPendingPhotos: () => setPendingPhotos([]) };
}
