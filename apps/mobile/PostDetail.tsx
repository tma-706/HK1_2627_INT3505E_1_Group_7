import { requireNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from './MobileUI';
import { PostPhoto } from './FoundPostCard';
import type { PublicPost } from '@lost-found/public-feed';
import { gatewayMode, gatewayReadTimeoutMs, loadPost } from './identity-api';
import { readWithTimeout } from './post-detail-requests';
import { displayLocation, foundTimeLabel } from './feed-post';
import { createOfflinePostShare, type NativePostShare, type ShareMode } from './offline/share-post';

type Result = { kind: 'loading' | 'missing' | 'error' } | { kind: 'ready'; post: PublicPost };

function chooseShareMode() {
  return new Promise<ShareMode | undefined>(resolve => {
    Alert.alert('Chia sẻ bài đăng', 'Ảnh tổng hợp giữ tên, vị trí và thời gian ngay trên ảnh.', [
      { text: 'Hủy', style: 'cancel', onPress: () => resolve(undefined) },
      { text: 'Từng ảnh kèm chữ', onPress: () => resolve('photos') },
      { text: 'Ảnh tổng hợp', onPress: () => resolve('card') },
    ], { cancelable: true, onDismiss: () => resolve(undefined) });
  });
}

const nativeShare: NativePostShare = (...args) =>
  requireNativeModule<{ share: NativePostShare }>('OfflinePostShareModule').share(...args);

export function FeedPostDetails({ title, type, areaId, publicLocationLabel, occurredAt, photos }: Pick<PublicPost, 'title' | 'type' | 'occurredAt' | 'photos'> & {
  areaId?: string;
  publicLocationLabel?: string;
}) {
  return <>
    {photos.map(photo => <PostPhoto key={photo.imageId} photo={photo} />)}
    <View style={styles.card}>
      <PostHeading title={title} type={type} />
      <View style={styles.facts}>
        <Text style={styles.area}>{areaId ? displayLocation(areaId, publicLocationLabel) : 'Chưa chọn điểm nhặt'}</Text>
        <Text style={styles.body}>{foundTimeLabel(occurredAt)}</Text>
      </View>
    </View>
  </>;
}

function PostHeading({ title, type }: Pick<PublicPost, 'title' | 'type'>) {
  return <>
    {type !== 'found' && <View style={styles.pill}>
      <Icon name="item" color={colors.accent} size={22} />
      <Text style={styles.kind}>Bài báo mất đồ</Text>
    </View>}
    <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
  </>;
}

export default function PostDetail({ postId, token, backLabel = 'Quay lại bảng tin', onBack,
  onRequestClaim, onReviewClaims, claimAccessError }: {
  postId: string;
  token?: string;
  backLabel?: string;
  onBack: () => void;
  onRequestClaim?: () => void;
  onReviewClaims?: () => void;
  claimAccessError?: () => void;
}) {
  const [result, setResult] = useState<Result>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [shareFailed, setShareFailed] = useState(false);
  const [shareOffline] = useState(() => createOfflinePostShare(chooseShareMode, nativeShare));
  const post = result.kind === 'ready' ? result.post : undefined;

  function sharePost() {
    if (!post || gatewayMode !== 'offline') return;
    setShareFailed(false);
    void shareOffline(post).catch(() => setShareFailed(true));
  }

  useEffect(() => readWithTimeout(
    signal => loadPost(postId, token, signal),
    value => setResult(value ? { kind: 'ready', post: value } : { kind: 'missing' }),
    () => setResult({ kind: 'error' }),
    gatewayReadTimeoutMs,
  ), [attempt, postId, token]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack]);

  return (
    <Screen>
      <Header title="Chi tiết bài" onBack={onBack} backLabel={backLabel}
        action={post && gatewayMode === 'offline' && <Button title="Chia sẻ" tone="plain" onPress={sharePost} />} />
      <ScrollView contentContainerStyle={styles.content}>
        {result.kind === 'loading' && <ActivityIndicator color={colors.accent} accessibilityLabel="Đang tải chi tiết bài" />}
        {result.kind === 'missing' && <Text accessibilityRole="alert" style={styles.body}>Bài không còn khả dụng.</Text>}
        {result.kind === 'error' && <>
          <Text accessibilityRole="alert" style={styles.body}>Chưa tải được bài. Bạn có thể thử lại.</Text>
          <Button title="Tải lại bài" tone="primary" onPress={() => {
            setResult({ kind: 'loading' });
            setAttempt(value => value + 1);
          }} />
        </>}
        {post && shareFailed && <>
          <Text accessibilityRole="alert" style={styles.body}>Chưa chia sẻ được bài.</Text>
          <Button title="Thử lại" accessibilityLabel="Thử chia sẻ lại" onPress={sharePost} />
        </>}
        {post && <FeedPostDetails title={post.title} type={post.type} areaId={post.areaId}
          publicLocationLabel={post.publicLocationLabel} occurredAt={post.occurredAt} photos={post.photos} />}
        {post && onRequestClaim && <Button title="Gửi yêu cầu nhận đồ" tone="primary" onPress={onRequestClaim} />}
        {post && onReviewClaims && <Button title="Yêu cầu nhận đồ" tone="primary" onPress={onReviewClaims} />}
        {post && claimAccessError && <>
          <Text accessibilityRole="alert" style={styles.body}>Chưa kiểm tra được quyền gửi hoặc duyệt yêu cầu.</Text>
          <Button title="Kiểm tra lại" onPress={claimAccessError} />
        </>}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 24, gap: 14 },
  card: { padding: 20, gap: 13, borderRadius: 25, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, backgroundColor: colors.soft,
    borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4 },
  heading: { fontSize: 29, fontWeight: '800', color: colors.ink, letterSpacing: -0.8 },
  kind: { color: colors.accent, fontWeight: '700', fontSize: 13, flexShrink: 1 },
  facts: { gap: 4 },
  area: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  body: { fontSize: 15, color: colors.muted, lineHeight: 22, flexShrink: 1 },
});
