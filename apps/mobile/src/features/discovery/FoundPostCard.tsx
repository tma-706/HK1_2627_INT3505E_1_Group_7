import { displayablePhoto } from '../media/photo-uri';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { PublicPost } from '@lost-found/public-feed';
import { displayLocation, foundTimeLabel } from './feed-post';
import { colors, Icon } from '../../shared/ui/MobileUI';

export function mergePosts(existing: PublicPost[], incoming: PublicPost[]) {
  const seen = new Set(existing.map(post => post.postId));
  const items = existing.slice();
  for (const post of incoming) {
    if (seen.has(post.postId)) continue;
    seen.add(post.postId);
    items.push(post);
  }
  return items;
}

export function PostPhoto({ photo, feed = false }: { photo?: PublicPost['photos'][number]; feed?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = photo?.url;
  if (!displayablePhoto(url) || failedUrl === url) {
    if (!feed) return null;
    return <View style={[styles.feedTile, styles.placeholder]} accessible={false}>
      <View style={styles.placeholderMark}><Icon name="item" color={colors.accent} size={26} /></View>
    </View>;
  }
  return <Image source={{ uri: url }} style={feed ? styles.feedTile : styles.largePhoto}
    resizeMode={feed ? 'cover' : 'contain'}
    accessibilityLabel={photo?.altText ?? 'Ảnh món đồ'} onError={() => setFailedUrl(url)} />;
}

export default function FoundPostCard({ post, onPress }: { post: PublicPost; onPress: () => void }) {
  const compact = post.photos.length <= 1;
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [styles.card, compact && styles.compactCard, pressed && styles.pressed]}>
      <View style={[styles.feedPhotos, compact && styles.compactPhoto]}>
        <View style={styles.feedRow}>
          {post.photos.length ? post.photos.slice(0, 3).map(photo =>
            <PostPhoto key={photo.imageId} photo={photo} feed />) : <PostPhoto feed />}
        </View>
        {post.photos.length > 3 && <View style={styles.feedRow}>
          {post.photos.slice(3).map(photo => <PostPhoto key={photo.imageId} photo={photo} feed />)}
        </View>}
      </View>
      <View style={[styles.cardBody, compact && styles.compactBody]}>
        <Text style={styles.title}>{post.title}</Text>
        <Text style={styles.area}>{displayLocation(post.areaId, post.publicLocationLabel)}</Text>
        <Text style={styles.date}>{foundTimeLabel(post.occurredAt)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16,
    overflow: 'hidden', gap: 0 },
  compactCard: { flexDirection: 'row', alignItems: 'center', padding: 10, gap: 12 },
  compactPhoto: { width: 92, aspectRatio: 1, borderRadius: 10, overflow: 'hidden' },
  compactBody: { flex: 1, padding: 0 },
  pressed: { backgroundColor: colors.soft },
  feedPhotos: { width: '100%', aspectRatio: 1.45, gap: 2 },
  feedRow: { flex: 1, flexDirection: 'row', gap: 2 },
  feedTile: { flex: 1, height: '100%', backgroundColor: colors.soft },
  largePhoto: { width: '100%', aspectRatio: 1.22, borderRadius: 16, backgroundColor: colors.soft },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  placeholderMark: { width: 45, height: 45, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  cardBody: { padding: 14, gap: 5 },
  title: { color: colors.ink, fontSize: 17, fontWeight: '800', letterSpacing: -0.25 },
  area: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  date: { color: colors.muted, fontSize: 12 },
});
