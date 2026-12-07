import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { requireNativeModule } from 'expo';
import { gateway, gatewayFetch } from '../../api/gateway';
import { displayLocation, foundTimeLabel } from './feed-post';
import { loadPost } from './post-detail-api';

type NativePostShare = {
  open(shareId: string, photoCount: number, text: string): Promise<void>;
};

function prepareCache(shareId: string) {
  const cache = new Directory(Paths.cache, 'post-share');
  cache.create({ idempotent: true });
  const cutoff = Date.now() - 24 * 60 * 60 * 1_000;
  for (const entry of cache.list()) {
    if (entry instanceof Directory && (entry.info().modificationTime ?? Infinity) < cutoff) entry.delete();
  }
  const directory = new Directory(cache, shareId);
  directory.create();
  return directory;
}

export async function sharePublicPost(postId: string, signal: AbortSignal) {
  const post = await loadPost(postId, undefined, signal);
  if (!post) return 'missing';
  if (signal.aborted) return;

  const native = requireNativeModule<NativePostShare>('PostShareModule');
  const shareId = randomUUID();
  const text = [
    post.title,
    `Vị trí: ${displayLocation(post.areaId, post.publicLocationLabel)}`,
    `Thời gian: ${foundTimeLabel(post.occurredAt)}`,
  ].join('\n');

  if (!post.photos.length) {
    await native.open(shareId, 0, text);
    return 'opened';
  }

  const directory = prepareCache(shareId);
  let handedOff = false;
  try {
    for (const [index, photo] of post.photos.entries()) {
      const url = gateway(`posts/${encodeURIComponent(postId)}/photos/${encodeURIComponent(photo.imageId)}`);
      const response = await gatewayFetch(url, { cache: 'no-store', signal });
      if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== 'image/webp') {
        throw new Error('Chưa tải được ảnh công khai.');
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (signal.aborted) return;
      if (!bytes.length) throw new Error('Ảnh công khai trống.');
      await new File(directory, `photo-${index + 1}.webp`).write(bytes);
    }
    if (signal.aborted) return;
    await native.open(shareId, post.photos.length, text);
    handedOff = true;
    return 'opened';
  } finally {
    if (!handedOff && directory.exists) directory.delete();
  }
}
