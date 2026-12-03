import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from './MobileUI';
import { PostPhoto } from './FoundPostCard';
import type { PublicPost } from '@lost-found/public-feed';
import { loadPost } from './identity-api';
import { displayLocation, foundTimeLabel } from './feed-post';
import { loadClaimQuestions } from './claim-questions-api';
import type { VerificationQuestions } from './found-post-api';

type Result = { kind: 'loading' | 'missing' | 'error' } | { kind: 'ready'; post: PublicPost };

export function FeedPostDetails({ title, type, areaId, publicLocationLabel, occurredAt, photo }: Pick<PublicPost, 'title' | 'type' | 'occurredAt'> & {
  areaId?: string;
  publicLocationLabel?: string;
  photo?: Pick<PublicPost['photos'][number], 'url' | 'altText'>;
}) {
  return <>
    <PostPhoto photo={photo} large />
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

type Claim =
  | { kind: 'idle' | 'checking' | 'checkError' | 'confirming' | 'confirmError' | 'denied' | 'expired' }
  | { kind: 'allowed'; questions: VerificationQuestions };

function readWithTimeout<T>(read: (signal: AbortSignal) => Promise<T>, receive: (value: T) => void, fail: () => void) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    fail();
  }, 12_000);
  void read(controller.signal).then(value => {
    if (!controller.signal.aborted) receive(value);
  }).catch(() => {
    if (!controller.signal.aborted) fail();
  }).finally(() => clearTimeout(timer));

  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}

export default function PostDetail({ postId, token, resumeClaim, backLabel = 'Quay lại bảng tin', onBack, onLogin }: {
  postId: string;
  token?: string;
  resumeClaim: boolean;
  backLabel?: string;
  onBack: () => void;
  onLogin: () => void;
}) {
  const [result, setResult] = useState<Result>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [claim, setClaim] = useState<Claim>({ kind: resumeClaim && token ? 'checking' : 'idle' });
  const post = result.kind === 'ready' ? result.post : undefined;

  useEffect(() => readWithTimeout(
    signal => loadPost(postId, token, signal),
    value => {
      setResult(value ? { kind: 'ready', post: value } : { kind: 'missing' });
      if (!value) setClaim({ kind: 'idle' });
    },
    () => setResult({ kind: 'error' }),
  ), [attempt, postId, token]);

  useEffect(() => {
    if (!post || !token) return;
    if (claim.kind === 'checking') {
      return readWithTimeout(
        signal => loadClaimQuestions(postId, token, signal),
        value => {
          if (value.kind === 'allowed') setClaim(value);
          else setClaim({ kind: value.kind === 'checkVisibility' ? 'confirming' : value.kind });
        },
        () => setClaim({ kind: 'checkError' }),
      );
    }
    if (claim.kind === 'confirming') {
      return readWithTimeout(
        signal => loadPost(postId, token, signal),
        value => {
          setResult(value ? { kind: 'ready', post: value } : { kind: 'missing' });
          setClaim({ kind: value ? 'denied' : 'idle' });
        },
        () => setClaim({ kind: 'confirmError' }),
      );
    }
  }, [claim.kind, post, postId, token]);

  const inHandoff = Boolean(post && token && claim.kind === 'allowed');
  function goBack() {
    if (inHandoff) setClaim({ kind: 'idle' });
    else onBack();
  }

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => back.remove();
  });

  if (inHandoff && claim.kind === 'allowed') {
    return <Screen>
      <Header title="Yêu cầu nhận đồ" onBack={goBack} backLabel="Quay lại chi tiết bài" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.area}>Câu hỏi xác minh</Text>
          {claim.questions.map(question => <Text key={question.questionId} style={styles.body}>{question.text}</Text>)}
        </View>
      </ScrollView>
    </Screen>;
  }

  const readFailed = result.kind === 'error' || claim.kind === 'confirmError';
  const checking = claim.kind === 'checking' || claim.kind === 'confirming';
  const confirming = claim.kind === 'confirming';
  const showPost = post && !readFailed && !confirming;
  return (
    <Screen>
      <Header title="Chi tiết bài" onBack={goBack} backLabel={backLabel} />
      <ScrollView contentContainerStyle={styles.content}>
        {(result.kind === 'loading' || confirming) && <ActivityIndicator color={colors.accent} accessibilityLabel="Đang tải chi tiết bài" />}
        {result.kind === 'missing' && <Text accessibilityRole="alert" style={styles.body}>Bài không còn khả dụng.</Text>}
        {readFailed && <>
          <Text accessibilityRole="alert" style={styles.body}>Chưa tải được bài. Bạn có thể thử lại.</Text>
          <Button title="Tải lại bài" tone="primary" onPress={() => {
            if (claim.kind === 'confirmError') setClaim({ kind: 'confirming' });
            else {
              setResult({ kind: 'loading' });
              setAttempt(value => value + 1);
            }
          }} />
        </>}
        {showPost && <FeedPostDetails title={post.title} type={post.type} areaId={post.areaId}
          publicLocationLabel={post.publicLocationLabel} occurredAt={post.occurredAt} photo={post.photos[0]} />}
      </ScrollView>
      {showPost && <View style={styles.footer}>
        {checking && <ActivityIndicator color={colors.accent} accessibilityLabel="Đang kiểm tra quyền nhận đồ" />}
        {claim.kind === 'denied' && <Text accessibilityRole="alert" style={styles.notice}>Thao tác chưa khả dụng.</Text>}
        {claim.kind === 'checkError' && <>
          <Text accessibilityRole="alert" style={styles.notice}>Chưa kiểm tra được quyền nhận đồ.</Text>
          <Button title="Thử lại" tone="primary" onPress={() => setClaim({ kind: 'checking' })} />
        </>}
        {(claim.kind === 'idle' || claim.kind === 'expired') && <Button title="Yêu cầu nhận đồ" tone="primary"
          onPress={() => {
            if (!token || claim.kind === 'expired') onLogin();
            else setClaim({ kind: 'checking' });
          }} />}
      </View>}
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
  footer: { gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  notice: { padding: 12, borderRadius: 15, backgroundColor: colors.soft, color: colors.muted, textAlign: 'center', fontSize: 14 },
});
