import { requireNativeModule } from 'expo';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { gateway, gatewayFetch } from '../../shared/api/gateway';
import { displayLocation, foundTimeLabel } from './feed-post';
import { loadPost } from './public-post-api';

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
            if (entry instanceof File && (entry.modificationTime ?? Infinity) < expired) entry.delete();
          }
          attachment = new File(cache, randomUUID() + '.webp');
          attachment.write(bytes);
          photoUri = await getContentUriAsync(attachment.uri);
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
    await requireNativeModule<NativePostShare>('PostShareModule').open(message, photoUri);
    handedOff = photoUri !== null;
    return 'opened';
  } finally {
    if (!handedOff && attachment?.exists) attachment.delete();
  }
}
