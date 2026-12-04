import type { PublicPost } from '@lost-found/public-feed';
import { displayLocation, foundTimeLabel } from '../feed-post';

type ShareablePost = Pick<PublicPost, 'title' | 'areaId' | 'publicLocationLabel' | 'occurredAt' | 'photos'>;
export type ShareMode = 'photos' | 'card';
export type NativePostShare = (title: string, details: string, photos: string[], asCard: boolean) => Promise<void>;

export function createOfflinePostShare(chooseMode: () => Promise<ShareMode | undefined>, share: NativePostShare) {
  let pending = false;

  return async function sharePost(post: ShareablePost) {
    if (pending) return;
    pending = true;
    try {
      const photos = post.photos.map(photo => photo.url);
      const mode = photos.length ? await chooseMode() : 'photos';
      if (!mode) return;

      const location = post.areaId ? displayLocation(post.areaId, post.publicLocationLabel) : 'Chưa chọn điểm nhặt';
      const details = [
        `Vị trí tìm thấy: ${location}`,
        `Thời gian tìm thấy: ${foundTimeLabel(post.occurredAt)}`,
      ].join('\n');
      await share(post.title, details, photos, mode === 'card');
    } finally {
      pending = false;
    }
  };
}
