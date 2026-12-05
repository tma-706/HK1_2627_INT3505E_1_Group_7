import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../MobileUI';
import {
  ClaimChatError, decideClaim, getClaim, getVerificationQuestions, listConversations, listMyClaims,
  listPostClaims, submitClaim, type ClaimSummary, type Conversation,
} from '../claim-chat-api';
import { gatewayReadTimeoutMs, type LocalSession } from '../identity-api';
import { displayTime, Page, ReadStatus, requestError, styles, useHardwareBack, useRead, useWrite, withRequestTimeout } from './ClaimChatUI';
import ConversationScreen from './ConversationScreen';

export type ClaimChatTarget =
  | { screen: 'claim' | 'review'; postId: string }
  | { screen: 'myClaims' | 'inbox' };

type ClaimSelection = { postId: string; claimId: string; review: boolean };

const statusLabel: Record<ClaimSummary['status'], string> = {
  pending: 'Đang chờ', approved: 'Đã chấp nhận', rejected: 'Đã từ chối',
  withdrawn: 'Đã rút', expired: 'Hết hạn', superseded: 'Hết hiệu lực',
};

export default function ClaimChatFlow({ target, session, onBack }: {
  target: ClaimChatTarget; session: LocalSession; onBack: () => void;
}) {
  const [inMyClaims, setInMyClaims] = useState(false);
  const [selected, setSelected] = useState<ClaimSelection>();
  const [conversationId, setConversationId] = useState<string>();
  const token = session.accessToken;

  if (conversationId) return <ConversationScreen key={JSON.stringify([session.accessToken, conversationId])} conversationId={conversationId}
    session={session} onBack={() => setConversationId(undefined)} />;
  if (selected) return <ClaimDetail key={selected.claimId} {...selected} token={token} open={setConversationId}
    onBack={() => setSelected(undefined)} />;
  if (target.screen === 'inbox') return <Inbox key={token} token={token} onBack={onBack} open={setConversationId} />;
  if (target.screen === 'claim' && !inMyClaims) {
    return <ClaimForm token={token} postId={target.postId} onBack={onBack} openMyClaims={() => setInMyClaims(true)} />;
  }
  const postId = target.screen === 'review' ? target.postId : undefined;
  return <ClaimList token={token} postId={postId} select={setSelected}
    onBack={inMyClaims ? () => setInMyClaims(false) : onBack} />;
}

function ClaimForm({ token, postId, onBack, openMyClaims }: {
  token: string; postId: string; onBack: () => void; openMyClaims: () => void;
}) {
  const read = useCallback((signal: AbortSignal) => getVerificationQuestions(token, postId, false, signal), [token, postId]);
  const data = useRead(read);
  const request = useWrite();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const questions = data.value?.questions ?? [];

  function send() {
    const payload = questions.map(question => ({
      questionId: question.questionId, answer: (answers[question.questionId] ?? '').trim(),
    }));
    if (!payload.length || payload.some(answer => !answer.answer)) return;
    setNotice('');
    request.write(signal => submitClaim(token, postId, { answers: payload }, signal), () => {
      setSubmitted(true);
    }, error => {
      const unknown = !(error instanceof ClaimChatError) || error.status >= 500;
      setUncertain(unknown);
      setNotice(requestError(error, unknown
        ? 'Chưa biết yêu cầu đã được gửi hay chưa. Hãy kiểm tra trong Yêu cầu của tôi.'
        : 'Chưa gửi được yêu cầu. Bài có thể đã ngừng nhận yêu cầu.'));
      if (error instanceof ClaimChatError && error.status === 422) data.refresh();
    });
  }

  return <Page title="Gửi yêu cầu nhận đồ" onBack={onBack}>
    {!submitted && <ReadStatus {...data} fallback="Chưa tải được câu hỏi. Bài có thể đã ngừng nhận yêu cầu." />}
    {!submitted && !data.loading && questions.map(question => <View key={question.questionId} style={styles.card}>
      <Text style={styles.heading}>{question.text}</Text>
      <TextInput multiline style={styles.input} accessibilityLabel={question.text}
        placeholder="Câu trả lời của bạn" value={answers[question.questionId] ?? ''}
        editable={!request.pending && !uncertain}
        onChangeText={answer => setAnswers(current => ({ ...current, [question.questionId]: answer }))} />
    </View>)}
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {submitted && <Text accessibilityLiveRegion="polite" style={styles.heading}>Yêu cầu đang chờ chủ bài duyệt.</Text>}
    {!submitted && questions.length > 0 && !data.loading && !uncertain &&
      <Button title={request.pending ? 'Đang gửi…' : 'Gửi yêu cầu'} tone="primary" onPress={send}
        disabled={request.pending || questions.some(question => !answers[question.questionId]?.trim())} />}
    <Button title="Yêu cầu của tôi" tone={submitted ? 'primary' : 'secondary'} onPress={openMyClaims}
      disabled={request.pending} />
  </Page>;
}

function ClaimList({ token, postId, select, onBack }: {
  token: string; postId?: string; select: (claim: ClaimSelection) => void; onBack: () => void;
}) {
  const [cursor, setCursor] = useState<string | null>(null);
  const read = useCallback((signal: AbortSignal) => postId
    ? listPostClaims(token, postId, cursor, signal) : listMyClaims(token, cursor, signal), [token, postId, cursor]);
  const page = useRead(read);
  const next = page.value?.nextCursor;
  function firstPage() {
    setCursor(null);
    page.refresh();
  }
  return <Page title={postId ? 'Yêu cầu nhận đồ' : 'Yêu cầu của tôi'} onBack={onBack}
    action={<Button title="Làm mới" tone="plain" disabled={page.loading} onPress={firstPage} />}>
    <ReadStatus {...page} fallback="Chưa tải được danh sách yêu cầu." />
    {!page.loading && page.value?.items.length === 0 && <Text style={styles.muted}>Chưa có yêu cầu nhận đồ.</Text>}
    {!page.loading && page.value?.items.map(claim => <View key={claim.claimId} style={styles.card}>
      <Text style={styles.heading}>{statusLabel[claim.status]}</Text>
      <Text style={styles.muted}>Gửi lúc {displayTime(claim.createdAt)}</Text>
      <Button title="Xem yêu cầu" onPress={() => select({
        claimId: claim.claimId, postId: claim.postId, review: Boolean(postId),
      })} />
    </View>)}
    {!page.loading && next && <Button title="Trang tiếp theo" onPress={() => setCursor(next)} />}
  </Page>;
}

function ClaimDetail({ token, postId, claimId, review, open, onBack }: ClaimSelection & {
  token: string; open: (id: string) => void; onBack: () => void;
}) {
  const read = useCallback(async (signal: AbortSignal) => {
    const claim = await getClaim(token, postId, claimId, signal);
    const questions = review
      ? await getVerificationQuestions(token, postId, true, signal).then(result => result.questions).catch(() => [])
      : [];
    return { claim, questions };
  }, [token, postId, claimId, review]);
  const data = useRead(read);
  const request = useWrite();
  const [updated, setUpdated] = useState<typeof data.value>();
  const [notice, setNotice] = useState('');
  const current = updated ?? data.value;
  const claim = current?.claim;

  function refresh() {
    setUpdated(undefined);
    setNotice('');
    data.refresh();
  }

  function confirm(decision: 'approve' | 'reject') {
    const approves = decision === 'approve';
    const title = approves ? 'Chấp nhận yêu cầu?' : 'Từ chối yêu cầu?';
    const detail = approves ? 'Bài sẽ ngừng nhận yêu cầu và hai bạn có thể trò chuyện.' : 'Yêu cầu này sẽ kết thúc.';
    Alert.alert(title, detail, [
      { text: 'Quay lại', style: 'cancel' },
      { text: approves ? 'Chấp nhận' : 'Từ chối', onPress: () => {
        setNotice('');
        request.write(signal => decideClaim(token, postId, claimId, { decision }, signal), result => {
          setUpdated({ claim: result, questions: current?.questions ?? [] });
        }, error => {
          setUpdated(undefined);
          setNotice(requestError(error, 'Chưa xác nhận được kết quả. Hãy kiểm tra trạng thái yêu cầu.'));
          data.refresh();
        });
      } },
    ]);
  }

  return <Page title="Chi tiết yêu cầu" onBack={onBack}
    action={<Button title="Làm mới" tone="plain" disabled={data.loading || request.pending} onPress={refresh} />}>
    <ReadStatus {...data} refresh={refresh} fallback="Chưa tải được yêu cầu." />
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {!data.loading && claim && <>
      <View style={styles.card}>
        <Text style={styles.heading}>{statusLabel[claim.status]}</Text>
        <Text style={styles.muted}>Gửi lúc {displayTime(claim.createdAt)}</Text>
      </View>
      {claim.answers.map((answer, index) => <View key={answer.questionId} style={styles.card}>
        <Text style={styles.heading}>{current?.questions.find(question => question.questionId === answer.questionId)?.text
          ?? `Câu trả lời ${index + 1}`}</Text>
        <Text style={styles.body}>{answer.answer}</Text>
      </View>)}
      {claim.conversationId && <Button title="Trò chuyện" tone="primary"
        onPress={() => { if (claim.conversationId) open(claim.conversationId); }} />}
      {review && claim.status === 'pending' && <>
        <Button title="Chấp nhận" tone="primary" disabled={request.pending} onPress={() => confirm('approve')} />
        <Button title="Từ chối" disabled={request.pending} onPress={() => confirm('reject')} />
      </>}
    </>}
  </Page>;
}

function Inbox({ token, onBack, open }: {
  token: string; onBack: () => void; open: (id: string) => void;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: Error }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);

  const load = useCallback((next: string | null, mode: 'first' | 'more' | 'refresh') => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(mode);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, signal => listConversations(token, next, signal))
      .then(page => {
        if (request.current !== controller) return;
        setItems(previous => {
          if (!next) return page.items;
          const merged = new Map(previous.map(item => [item.conversationId, item]));
          for (const item of page.items) merged.set(item.conversationId, item);
          return [...merged.values()];
        });
        setCursor(page.nextCursor === next ? null : page.nextCursor);
        setFailed(undefined);
      }, (error: Error) => {
        if (request.current !== controller) return;
        const status = error instanceof ClaimChatError ? error.status : undefined;
        const denied = status === 401 || status === 403 || status === 404;
        if (denied) {
          setItems([]);
          setCursor(null);
        }
        setFailed({ error, cursor: denied || status === 400 ? null : next });
      }).finally(() => {
        if (request.current !== controller) return;
        request.current = null;
        setLoading(null);
      });
  }, [token]);

  useEffect(() => {
    load(null, 'first');
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  const refresh = () => load(failed?.cursor ?? null, 'refresh');
  return <Screen>
    <Header title="Tin nhắn" onBack={onBack} />
    <FlatList data={items} keyExtractor={item => item.conversationId}
      alwaysBounceVertical contentContainerStyle={inboxStyles.content}
      accessibilityActions={[{ name: 'refresh', label: 'Làm mới danh sách' }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListEmptyComponent={!loading && !failed ? <Text style={inboxStyles.status}>Chưa có hội thoại.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={inboxStyles.status} color={colors.accent} accessibilityLabel="Đang tải hội thoại" />
        : failed ? <Text accessibilityRole="alert" style={[inboxStyles.status, styles.error]}>
          {requestError(failed.error, 'Chưa tải được hội thoại. Vuốt xuống để thử lại.')}
        </Text> : undefined}
      renderItem={({ item }) => <ConversationRow conversation={item} onOpen={() => open(item.conversationId)} />} />
  </Screen>;
}

function ConversationRow({ conversation, onOpen }: { conversation: Conversation; onOpen: () => void }) {
  const title = conversation.interactionType === 'claim' ? 'Yêu cầu nhận đồ' : 'Phản hồi tìm đồ';
  const time = displayTime(conversation.updatedAt);
  const readOnly = conversation.mode === 'readOnly';
  return <Pressable onPress={onOpen} accessibilityRole="button"
    accessibilityLabel={`Mở hội thoại, ${title}, ${time}${readOnly ? ', Chỉ đọc' : ''}`}
    style={({ pressed }) => [inboxStyles.row, pressed && inboxStyles.pressed]}>
    <View style={inboxStyles.avatar}><Icon name="profile" color={colors.accent} /></View>
    <Text style={[styles.heading, inboxStyles.title]}>{title}</Text>
    <View style={inboxStyles.metadata}>
      <Text style={styles.muted}>{time}</Text>
      {readOnly && <Text style={inboxStyles.badge}>Chỉ đọc</Text>}
    </View>
  </Pressable>;
}

const inboxStyles = StyleSheet.create({
  content: { flexGrow: 1 },
  status: { padding: 18 },
  row: { minHeight: 80, padding: 18, gap: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pressed: { backgroundColor: colors.soft },
  title: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.soft },
  metadata: { alignItems: 'flex-end', gap: 4, maxWidth: '42%' },
  badge: { color: colors.accent, backgroundColor: colors.soft, paddingHorizontal: 8, borderRadius: 10 },
});
