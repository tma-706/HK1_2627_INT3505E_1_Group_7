import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { gatewayReadTimeoutMs } from '../../api/gateway';
import { colors } from '../../shared/MobileUI';
import { displayablePhoto } from '../../shared/photo-uri';
import { loadPost } from '../feed/post-detail-api';
import { readWithTimeout } from '../feed/post-detail-requests';
import { getMyPost, MyPostsError } from './my-posts-api';

export function usePostIdentity(postId: string | undefined, token: string, revision?: number) {
  const [result, setResult] = useState<{
    postId: string;
    token: string;
    title: string;
    photoUrl?: string;
  }>();

  useEffect(() => {
    if (!postId) {
      setResult(undefined);
      return;
    }
    return readWithTimeout(async signal => {
      // Public Found detail and the owner projection both enforce their existing visibility rules.
      const post = await loadPost(postId, token, signal) ?? await getMyPost(token, postId, signal)
        .catch(error => {
          if (error instanceof MyPostsError && error.status === 404) return undefined;
          throw error;
        });
      if (!post || post.postId !== postId) return undefined;
      return { postId, token, title: post.title, photoUrl: post.photos[0]?.url };
    }, setResult, () => setResult(undefined), gatewayReadTimeoutMs);
  }, [postId, token, revision]);

  return result && result.postId === postId && result.token === token ? result : undefined;
}

export function ItemThumbnail({ url, size }: { url?: string; size: number }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!displayablePhoto(url) || failedUrl === url) return null;
  return <View style={[styles.thumbnail, { width: size, height: size }]} accessible={false}>
    <Image source={{ uri: url }} style={styles.photo} onError={() => setFailedUrl(url)} />
  </View>;
}

const styles = StyleSheet.create({
  thumbnail: { flexShrink: 0, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.soft },
  photo: { width: '100%', height: '100%' },
});
