import { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { loadPost } from '../discovery/public-post-api';
import { displayablePhoto } from '../media/photo-uri';
import { getMyPost } from '../posts/my-posts-api';

export function useConversationItem(postId: string | undefined, token: string, revision?: number | string) {
  const [item, setItem] = useState<{ postId: string; token: string; revision?: number | string; title: string; photoUrl?: string }>();

  useEffect(() => {
    if (!postId) {
      setItem(undefined);
      return;
    }
    return readWithTimeout(async signal => {
      const post = await loadPost(postId, token, signal) ?? await getMyPost(token, postId, signal);
      if (post.postId !== postId) return undefined;
      return { postId, token, revision, title: post.title, photoUrl: post.photos[0]?.url };
    }, setItem, () => setItem(undefined), gatewayReadTimeoutMs);
  }, [postId, token, revision]);

  return item?.postId === postId && item?.token === token && item.revision === revision ? item : undefined;
}

export function ItemThumbnail({ url, size }: { url?: string; size: number }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!displayablePhoto(url) || failedUrl === url) return null;
  return <Image accessible={false} source={{ uri: url }} style={[styles.thumbnail, { width: size, height: size }]}
    onError={() => setFailedUrl(url)} />;
}

const styles = StyleSheet.create({
  thumbnail: { flexShrink: 0, borderRadius: 12 },
});
