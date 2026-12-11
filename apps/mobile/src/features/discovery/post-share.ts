import { requireNativeModule } from 'expo';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { gateway, gatewayFetch } from '../../shared/api/gateway';
import { displayLocation, foundTimeLabel } from './feed-post';
import { loadPost } from './public-post-api';

type V101PostShare = { open(shareId: string, photoCount: number, text: string): Promise<void> };

const useV101ShareProvider = process.env.EXPO_PUBLIC_V101_NATIVE_SHELL === '1';

type NativePostShare = { open(text: string, photoUri: string | null): Promise<void> };

async function readPhoto(postId: string, imageId: string, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) return null;
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 10_000);
  try {
    const response = await gatewayFetch(gateway(`posts/${encodeURIComponent(postId)}/photos/${encodeURIComponent(imageId)}`),
      { cache: 'no-store', signal: controller.signal });
    if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== 'image/webp') return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length && !controller.signal.aborted ? bytes : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

export async function sharePublicPost(postId: string, signal: AbortSignal) {
  let post = await loadPost(postId, undefined, signal);
  if (signal.aborted) return;
  if (!post) return 'missing';

  let attachment: File | undefined;
  const shareId = randomUUID();
  let shareDirectory: Directory | undefined;
  let photoUri: string | null = null;
  let handedOff = false;
  try {
    const firstPhoto = post.photos[0];
    if (firstPhoto) {
      const bytes = await readPhoto(postId, firstPhoto.imageId, signal);
      if (signal.aborted) return;
      if (bytes) {
        try {
          const cache = new Directory(Paths.cache, 'post-share');
          cache.create({ idempotent: true });
          const expired = Date.now() - 24 * 60 * 60 * 1_000;
          for (const entry of cache.list()) {
            const modifiedAt = entry instanceof Directory ? entry.info().modificationTime : entry.modificationTime;
            if ((modifiedAt ?? Infinity) < expired) entry.delete();
          }
          if (useV101ShareProvider) {
            shareDirectory = new Directory(cache, shareId);
            shareDirectory.create();
            attachment = new File(shareDirectory, 'photo-1.webp');
          } else {
            attachment = new File(cache, shareId + '.webp');
          }
          await attachment.write(bytes);
          photoUri = useV101ShareProvider ? attachment.uri : await getContentUriAsync(attachment.uri);
        } catch {
          // The public text and link can still be shared if the attachment could not be prepared.
        }
      }
      if (!photoUri && !signal.aborted) post = await loadPost(postId, undefined, signal);
    }
    if (signal.aborted) return;
    if (!post) return 'missing';

    const url = new URL(post.shareUrl);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Liên kết chia sẻ không hợp lệ.');
    const location = post.areaId ? displayLocation(post.areaId, post.publicLocationLabel) : post.publicLocationLabel;
    const message = [post.title, location && `Vị trí nhặt ${location}`,
      post.occurredAt && `Thời gian nhặt ${foundTimeLabel(post.occurredAt)}`, post.shareUrl].filter(Boolean).join('\n');
    if (useV101ShareProvider) {
      await requireNativeModule<V101PostShare>('PostShareModule').open(shareId, photoUri ? 1 : 0, message);
    } else {
      await requireNativeModule<NativePostShare>('PostShareModule').open(message, photoUri);
    }
    handedOff = photoUri !== null;
    return 'opened';
  } finally {
    if (!handedOff) {
      if (shareDirectory?.exists) shareDirectory.delete();
      else if (attachment?.exists) attachment.delete();
    }
  }
}
