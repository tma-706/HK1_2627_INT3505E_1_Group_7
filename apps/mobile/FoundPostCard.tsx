import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { PublicPost } from '@lost-found/public-feed';
import { foundTimeLabel, publicAreaLabel } from './feed-post';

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

export default function FoundPostCard({ post, onPress }: { post: PublicPost; onPress: () => void }) {
  const photo = post.photos[0];
  return (
    <Pressable accessibilityRole="button" style={styles.card} onPress={onPress}>
      {photo?.url.startsWith('https://') && <Image source={{ uri: photo.url }} style={styles.photo}
        accessibilityLabel={photo.altText ?? 'Ảnh đồ nhặt'} />}
      <View style={styles.cardBody}>
        <Text style={styles.title}>{post.title}</Text>
        <View style={styles.facts}>
          <Text style={styles.body}>{publicAreaLabel(post.areaId)}</Text>
          <Text style={styles.body}>{foundTimeLabel(post.occurredAt)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5E0F0', borderRadius: 15, overflow: 'hidden' },
  photo: { width: '100%', aspectRatio: 2, backgroundColor: '#E5EBF3' },
  cardBody: { padding: 12, gap: 5 },
  title: { color: '#10192C', fontSize: 17, fontWeight: '800' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  body: { color: '#405675', fontSize: 14 },
});
