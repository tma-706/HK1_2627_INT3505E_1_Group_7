import { useEffect, useState } from 'react';
import { ActivityIndicator, Button, Image, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { PublicPost } from '@lost-found/public-feed';
import { loadPost } from './identity-api';
import { foundTimeLabel, publicAreaLabel } from './feed-post';
import { AuthorAvatar } from './ProfileFlow';

type Result = { kind: 'loading' | 'missing' | 'error' } | { kind: 'ready'; post: PublicPost };

export default function PostDetail({ postId, fromFeed, token, intent, backLabel = 'Quay lại bảng tin', onBack, onLogin }: {
  postId: string;
  fromFeed?: boolean;
  token?: string;
  intent?: PublicPost['type'];
  backLabel?: string;
  onBack: () => void;
  onLogin: (type: PublicPost['type']) => void;
}) {
  const [result, setResult] = useState<Result>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setResult({ kind: 'error' });
    }, 12_000);
    setResult({ kind: 'loading' });
    loadPost(postId, token, controller.signal).then(post => {
      if (!controller.signal.aborted) setResult(post ? { kind: 'ready', post } : { kind: 'missing' });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ kind: 'error' });
    }).finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [attempt, postId, token]);

  const photo = result.kind === 'ready' ? result.post.photos[0] : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      {fromFeed && <StatusBar barStyle="dark-content" />}
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack}
          style={styles.backButton}>
          <View accessible={false} style={styles.backIcon}>
            <View style={styles.backHead} />
            <View style={styles.backShaft} />
          </View>
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Chi tiết bài</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {result.kind === 'loading' && <ActivityIndicator accessibilityLabel="Đang tải chi tiết bài" />}
        {result.kind === 'missing' && <Text accessibilityRole="alert">Bài không còn khả dụng.</Text>}
        {result.kind === 'error' && <>
          <Text accessibilityRole="alert">Chưa tải được bài. Bạn có thể thử lại.</Text>
          <Button title="Tải lại bài" onPress={() => { setResult({ kind: 'loading' }); setAttempt(value => value + 1); }} />
        </>}
        {result.kind === 'ready' && <>
          {!fromFeed && <Text style={styles.kind}>{result.post.type === 'found' ? 'Bài báo nhặt đồ' : 'Bài báo mất đồ'}</Text>}
          <Text accessibilityRole="header" style={styles.heading}>{result.post.title}</Text>
          {fromFeed && <>
            {photo?.url.startsWith('https://') && <Image source={{ uri: photo.url }} style={styles.photo}
              accessibilityLabel={photo.altText ?? 'Ảnh đồ nhặt'} />}
            <Text style={styles.body}>{publicAreaLabel(result.post.areaId)} · {foundTimeLabel(result.post.occurredAt)}</Text>
          </>}
          {!fromFeed && <>
            <Text style={styles.body}>{result.post.description}</Text>
            <View style={styles.author}>
              <AuthorAvatar uri={result.post.author.avatarUrl} name={result.post.author.displayName} small />
              <Text style={styles.body}>{result.post.author.displayName}</Text>
            </View>
          </>}
          {token
            ? <Text accessibilityRole="alert">{intent && intent !== result.post.type
              ? 'Thao tác đã chọn không phù hợp với loại bài hiện tại.'
              : 'Thao tác trên bài này chưa khả dụng.'}</Text>
            : <Button title={result.post.type === 'found' ? 'Yêu cầu nhận đồ' : 'Gửi phản hồi'}
              onPress={() => onLogin(result.post.type)} />}
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', aspectRatio: 2, borderRadius: 15 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8,
    backgroundColor: '#FFFFFF', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#D5E0F0' },
  backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backIcon: { width: 24, height: 24 },
  backHead: { position: 'absolute', top: 7, left: 5, width: 10, height: 10, borderColor: '#263E71',
    borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }] },
  backShaft: { position: 'absolute', top: 11, left: 4, width: 16, height: 2, backgroundColor: '#263E71', borderRadius: 1 },
  headerTitle: { flex: 1, fontSize: 18, color: '#10192C', fontWeight: '700' },
  content: { padding: 24, gap: 16 },
  heading: { fontSize: 23, color: '#10192C', fontWeight: '700' },
  kind: { fontSize: 15, color: '#1E4BDD', fontWeight: '600' },
  body: { fontSize: 15, color: '#506279', lineHeight: 22 },
});
