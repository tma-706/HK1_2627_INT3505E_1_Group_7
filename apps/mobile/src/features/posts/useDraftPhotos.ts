import { useState } from 'react';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { selectPhoto, type PendingPhoto } from '../../api/image-upload';

export const maxDraftPhotos = 5;

export function useDraftPhotos(attachedCount: number) {
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photoCount = attachedCount + pendingPhotos.length;

  async function pickPhotos() {
    const remaining = maxDraftPhotos - photoCount;
    if (pickingPhotos || remaining <= 0) return;
    setPickingPhotos(true);
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: remaining > 1,
        orderedSelection: remaining > 1, selectionLimit: remaining });
      if (result.canceled) return;
      const selected = result.assets.map(({ uri }) => selectPhoto(uri));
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

  function removePendingPhoto(photo: PendingPhoto) {
    setPendingPhotos(items => items.filter(item => item !== photo));
  }

  return { pendingPhotos, pickingPhotos, photoCount, pickPhotos, removePendingPhoto,
    clearPendingPhotos: () => setPendingPhotos([]) };
}
