import { useState } from 'react';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { selectPhoto, type PendingPhoto } from '../media/image-upload';

export function useDraftPhotos(savedCount: number) {
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photoCount = savedCount + pendingPhotos.length;

  async function pickPhotos() {
    const remaining = 5 - photoCount;
    if (pickingPhotos || remaining <= 0) return;
    setPickingPhotos(true);
    try {
      const selection = await launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: remaining > 1, orderedSelection: remaining > 1, selectionLimit: remaining,
      });
      if (selection.canceled) return;
      const selected = selection.assets.map(({ uri }) => selectPhoto(uri));
      setPendingPhotos(items => {
        const used = new Set(items.map(item => item.uri));
        const fresh = selected.filter(({ uri }) => {
          if (used.has(uri)) return false;
          used.add(uri);
          return true;
        });
        return [...items, ...fresh.slice(0, remaining)];
      });
    } finally {
      setPickingPhotos(false);
    }
  }

  function removePending(key: string) {
    setPendingPhotos(items => items.filter(item => item.key !== key));
  }

  return { pendingPhotos, pickingPhotos, photoCount, pickPhotos, removePending, clearPending: () => setPendingPhotos([]) };
}
