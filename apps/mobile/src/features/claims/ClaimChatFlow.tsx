import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/MobileUI';
import {
  ClaimChatError, decideClaim, decideFinderResponse, getClaim, getFinderResponse, getVerificationQuestions, listConversations, listMyClaims, listNotifications, listPostResponses,
  listPostClaims, submitClaim, type ClaimSummary, type Conversation, type FinderResponse, type Notification,
} from './claim-chat-api';
import { type LocalSession } from '../auth/identity-api';
import { gatewayReadTimeoutMs } from '../../api/gateway';
import { conversationDate, deniedStatus, displayTime, Page, ReadStatus, requestError, styles, useHardwareBack, useRead, useWrite, withRequestTimeout } from './ClaimChatUI';
import ConversationScreen from './ConversationScreen';
import { ItemThumbnail, usePostIdentity } from '../posts/PostIdentity';

export type ClaimChatTarget =
  | { screen: 'claim'; postId: string }
  | { screen: 'review'; postId: string; kind?: 'found' | 'lost'; activeConversationId?: string | null; initialConversationId?: string }
  | { screen: 'inbox' }
  | { screen: 'activity'; activity: { target: 'conversation' | 'claim' | 'finderResponse'; postId: string; resourceId: string } };

type ClaimSelection = { postId: string; claimId: string; review: boolean; response?: boolean };

const statusLabel: Record<ClaimSummary['status'] | FinderResponse['status'], string> = {
  pending: 'Chờ duyệt', held: 'Đang chờ kết quả trao trả', accepted: 'Đã chấp nhận', declined: 'Đã từ chối', approved: 'Đã chấp nhận', rejected: 'Đã từ chối',
  withdrawn: 'Đã rút', expired: 'Hết hạn', superseded: 'Hết hiệu lực',
};

export default function ClaimChatFlow({
  target, session, onBack, onLogin, initiallyUncertain, onUncertainChange, onConversationVisibilityChange, inboxTabs, reviewHeader,
}: {
  target: ClaimChatTarget; session: LocalSession; onBack: () => void; onLogin: () => void;
  initiallyUncertain: boolean; onUncertainChange: (uncertain: boolean) => void;
  onConversationVisibilityChange: (open: boolean) => void;
  inboxTabs?: ReactNode;
  reviewHeader?: ReactNode;
}) {
  const [inMyClaims, setInMyClaims] = useState(false);
  const activity = target.screen === 'activity' ? target.activity : undefined;
  const [selected, setSelected] = useState<ClaimSelection | undefined>(() =>
    activity && activity.target !== 'conversation' ? {
      postId: activity.postId, claimId: activity.resourceId, review: false, response: activity.target === 'finderResponse',
    } : undefined);
  const initialChatId = target.screen === 'review' ? target.initialConversationId : undefined;
  const [conversationId, setConversationId] = useState(activity?.target === 'conversation' ? activity.resourceId : initialChatId);
  const [notifications, setNotifications] = useState(false);
  const token = session.accessToken;
  const conversationOpen = Boolean(conversationId);
  useLayoutEffect(() => {
    if (!conversationOpen) return;
    onConversationVisibilityChange(true);
    return () => onConversationVisibilityChange(false);
  }, [conversationOpen, onConversationVisibilityChange]);

  const conversation = conversationId && <ConversationScreen key={conversationId} conversationId={conversationId}
    session={session} onBack={initialChatId ? onBack : () => setConversationId(undefined)} onLogin={onLogin} />;
  const showHistory = inMyClaims;
  if (target.screen === 'claim') {
    const formVisible = !showHistory;
    const historyVisible = showHistory && !selected && !conversationId;
    return <>
      <View style={formVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={formVisible ? 'auto' : 'none'} accessibilityElementsHidden={!formVisible}
        importantForAccessibility={formVisible ? 'auto' : 'no-hide-descendants'}>
        <ClaimForm active={formVisible} token={token} postId={target.postId} onBack={onBack} onLogin={onLogin}
          initiallyUncertain={initiallyUncertain} onUncertainChange={onUncertainChange}
          openMyClaims={() => setInMyClaims(true)} />
      </View>
      {showHistory && <View style={historyVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={historyVisible ? 'auto' : 'none'} accessibilityElementsHidden={!historyVisible}
        importantForAccessibility={historyVisible ? 'auto' : 'no-hide-descendants'}>
        <SentClaimList active={historyVisible} token={token} select={setSelected} onLogin={onLogin}
          sourcePostId={target.postId}
          onBack={() => setInMyClaims(false)} />
      </View>}
      {selected && !conversationId && <ClaimDetail key={selected.claimId} {...selected} token={token}
        open={setConversationId} onLogin={onLogin} onBack={() => setSelected(undefined)} />}
      {conversation}
    </>;
  }

  if (conversation) return conversation;
  if (selected) {
    const Detail = selected.response ? FinderResponseDetail : ClaimDetail;
    return <Detail key={selected.claimId} {...selected} token={token} open={setConversationId}
      onBack={() => setSelected(undefined)} onLogin={onLogin} />;
  }
  if (target.screen === 'inbox' || target.screen === 'activity') return notifications
    ? <ActivityNotifications token={token} onBack={() => setNotifications(false)} onLogin={onLogin}
        onOpen={item => {
          if (item.target === 'conversation') setConversationId(item.targetId ?? item.resourceId);
          else if (item.postId && (item.target === 'claim' || item.target === 'finderResponse')) {
            setSelected({ postId: item.postId, claimId: item.resourceId, review: false, response: item.target === 'finderResponse' });
          }
        }} />
    : <Inbox key={token} token={token} tabs={inboxTabs} onBack={onBack} open={setConversationId}
        openNotifications={() => setNotifications(true)} />;
  const activeChat = target.activeConversationId;
  return <ClaimReviewList token={token} postId={target.postId} select={setSelected} onBack={onBack}
    response={target.kind === 'lost'} postHeader={reviewHeader}
    openActive={activeChat ? () => setConversationId(activeChat) : undefined} />;
}

const uncertainNotice = 'Chưa rõ yêu cầu đã được gửi hay chưa. Hãy kiểm tra trong Yêu cầu của tôi.';

function ClaimForm({ active, token, postId, onBack, onLogin, openMyClaims, initiallyUncertain, onUncertainChange }: {
  active: boolean; onLogin: () => void; initiallyUncertain: boolean; onUncertainChange: (uncertain: boolean) => void;
  token: string; postId: string; onBack: () => void; openMyClaims: () => void;
}) {
  const read = useCallback((signal: AbortSignal) => getVerificationQuestions(token, postId, false, signal), [token, postId]);
  const request = useWrite();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [uncertain, setUncertain] = useState(initiallyUncertain);
  const [postDenied, setPostDenied] = useState<ClaimChatError>();
  const data = useRead(read, active && !submitted && !uncertain && !postDenied);
  const denied = deniedStatus(postDenied ?? data.error);
  const questions = data.value?.questions ?? [];

  useEffect(() => {
    if (denied) setAnswers({});
    else if (data.value) {
      const ids = new Set(data.value.questions.map(question => question.questionId));
      setAnswers(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
    }
  }, [data.value, denied]);

  function send() {
    if (!active || denied || request.pending || data.loading || uncertain || submitted) return;
    const payload = questions.map(question => ({
      questionId: question.questionId, answer: (answers[question.questionId] ?? '').trim(),
    }));
    if (!payload.length || payload.some(answer => !answer.answer)) return;
    setNotice('');
    request.write(signal => {
      // A cancelled client request can still commit. Keep this marker outside the screen.
      onUncertainChange(true);
      return submitClaim(token, postId, { answers: payload }, signal);
    }, () => {
      onUncertainChange(false);
      setSubmitted(true);
    }, error => {
      if (!(error instanceof ClaimChatError) || error.status >= 500) {
        setUncertain(true);
        return;
      }
      onUncertainChange(false);
      if (deniedStatus(error)) {
        setPostDenied(error);
        setAnswers({});
        data.clear();
      } else if (error.status === 422 && error.answersCode === 'CLAIM_QUESTIONS_CHANGED') {
        setNotice('Câu hỏi đã thay đổi. Kiểm tra bộ câu hỏi mới trước khi gửi lại.');
        data.refresh();
      } else if (error.status === 429) {
        setNotice(error.retryAfter === undefined ? 'Bạn đã dùng hết lượt gửi yêu cầu.'
          : `Bạn đã dùng hết lượt gửi yêu cầu. Có thể thử lại từ ${displayTime(new Date(Date.now() + error.retryAfter * 1000).toISOString(), 'medium')}.`);
      } else {
        setNotice(error.status === 409 ? 'Bài có thể đã ngừng nhận yêu cầu hoặc bạn đã có yêu cầu đang chờ.'
          : 'Dữ liệu gửi chưa hợp lệ. Hãy kiểm tra câu trả lời.');
      }
    });
  }

  const showReadStatus = !submitted && !uncertain && !denied;
  return <Page title="Gửi yêu cầu nhận đồ" onBack={onBack} active={active}
    refresh={showReadStatus ? { run: () => { if (!request.pending && !data.loading) data.refresh(); },
      pending: data.loading, disabled: request.pending } : undefined}>
    {showReadStatus && <ReadStatus {...data} retryButton={false}
      fallback={data.error instanceof ClaimChatError && data.error.status === 409
        ? 'Hiện bạn chưa thể gửi yêu cầu cho bài này. Vuốt xuống để kiểm tra lại.'
        : 'Chưa tải được câu hỏi. Vuốt xuống để thử lại.'} />}
    {denied && <Text accessibilityRole="alert" style={styles.error}>{requestError(postDenied ?? data.error, '')}</Text>}
    {denied === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!submitted && !denied && !data.loading && questions.map(question => <View key={question.questionId} style={styles.card}>
      <Text style={styles.heading}>{question.text}</Text>
      <TextInput multiline style={styles.input} accessibilityLabel={question.text}
        placeholder="Câu trả lời của bạn" value={answers[question.questionId] ?? ''}
        editable={!request.pending && !uncertain}
        onChangeText={answer => setAnswers(current => ({ ...current, [question.questionId]: answer }))} />
    </View>)}
    {(uncertain || (!denied && !!notice)) && <Text accessibilityRole="alert" style={styles.error}>
      {uncertain ? uncertainNotice : notice}
    </Text>}
    {submitted && <Text accessibilityLiveRegion="polite" style={styles.heading}>Yêu cầu đang chờ chủ bài duyệt.</Text>}
    {!submitted && !denied && questions.length > 0 && !data.loading && !uncertain &&
      <Button title={request.pending ? 'Đang gửi…' : 'Gửi yêu cầu'} tone="primary" onPress={send}
        disabled={request.pending || questions.some(question => !answers[question.questionId]?.trim())} />}
    {!denied && <Button title="Yêu cầu của tôi" tone={submitted ? 'primary' : 'secondary'} onPress={openMyClaims}
      disabled={request.pending} />}
  </Page>;
}

function SentClaimList({ active, token, sourcePostId, select, onBack, onLogin }: {
  active: boolean; token: string; sourcePostId?: string; select: (claim: ClaimSelection) => void;
  onBack: () => void; onLogin: () => void;
}) {
  useHardwareBack(onBack, active);
  const [items, setItems] = useState<ClaimSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: unknown }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);
  const started = useRef(false);

  const load = useCallback((next: string | null, mode: 'first' | 'more' | 'refresh') => {
    if (!active || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(mode);
    let pageCursor = next;
    void withRequestTimeout(controller, gatewayReadTimeoutMs, async signal => {
      try {
        return await listMyClaims(token, pageCursor, signal);
      } catch (error) {
        if (!pageCursor || !(error instanceof ClaimChatError) || error.status !== 400 || signal.aborted) throw error;
        pageCursor = null;
        return listMyClaims(token, null, signal);
      }
    }).then(page => {
      if (request.current !== controller) return;
      setItems(previous => {
        const merged = new Map((pageCursor ? previous : []).map(item => [item.claimId, item]));
        for (const item of page.items) merged.set(item.claimId, item);
        return [...merged.values()];
      });
      setCursor(page.nextCursor === pageCursor ? null : page.nextCursor);
      setFailed(undefined);
    }, error => {
      if (request.current !== controller) return;
      if (deniedStatus(error)) {
        setItems([]);
        setCursor(null);
        pageCursor = null;
      }
      setFailed({ error, cursor: pageCursor });
    }).finally(() => {
      if (request.current !== controller) return;
      request.current = null;
      started.current = true;
      setLoading(null);
    });
  }, [active, token]);

  useLayoutEffect(() => {
    if (!active) return;
    if (!started.current) load(null, 'first');
    else setLoading(null);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [active, load]);

  const denied = deniedStatus(failed?.error);
  const refresh = () => { if (!denied) load(failed?.cursor ?? null, 'refresh'); };
  return <Screen>
    <Header title="Yêu cầu của tôi" onBack={onBack} />
    <FlatList data={items} keyExtractor={item => item.claimId} alwaysBounceVertical
      contentContainerStyle={inboxStyles.content}
      accessibilityActions={!denied ? [{ name: 'refresh', label: 'Làm mới danh sách' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={denied ? undefined : refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListEmptyComponent={!loading && !failed ? <Text style={inboxStyles.status}>Chưa có yêu cầu nhận đồ.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={inboxStyles.status} color={colors.accent} accessibilityLabel="Đang tải yêu cầu" />
        : failed ? <View style={inboxStyles.status}>
          <Text accessibilityRole="alert" style={styles.error}>
            {requestError(failed.error, failed.cursor ? 'Chưa tải được yêu cầu cũ. Vuốt xuống để thử lại.'
              : 'Chưa tải được danh sách yêu cầu. Vuốt xuống để thử lại.')}
          </Text>
          {denied === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
        </View> : undefined}
      renderItem={({ item }) => {
        const title = item.postId === sourcePostId ? 'Yêu cầu cho bài đang xem' : 'Yêu cầu nhận đồ';
        const time = displayTime(item.createdAt, 'medium');
        return <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${statusLabel[item.status]}, ${time}`}
          onPress={() => select({ postId: item.postId, claimId: item.claimId, review: false })}
          style={({ pressed }) => [inboxStyles.row, pressed && inboxStyles.pressed]}>
          <View style={inboxStyles.avatar}><Icon name="item" color={colors.accent} /></View>
          <Text style={[styles.heading, inboxStyles.title]}>{title}</Text>
          <View style={inboxStyles.metadata}>
            <Text style={styles.muted}>{time}</Text>
            <Text style={inboxStyles.badge}>{statusLabel[item.status]}</Text>
          </View>
        </Pressable>;
      }} />
  </Screen>;
}

function itemId(item: ClaimSummary | FinderResponse) {
  return 'claimId' in item ? item.claimId : item.responseId;
}

function ClaimReviewList({ token, postId, select, onBack, postHeader, response, openActive }: {
  postHeader?: ReactNode; response: boolean; openActive?: () => void;
  token: string; postId: string; select: (claim: ClaimSelection) => void; onBack: () => void;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<Array<ClaimSummary | FinderResponse>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: unknown; cursorRejected: boolean }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);

  const load = useCallback((pageCursor: string | null, mode: 'first' | 'more' | 'refresh') => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(mode);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, async signal =>
      response ? await listPostResponses(token, postId, pageCursor, signal) : await listPostClaims(token, postId, pageCursor, signal),
    ).then(page => {
      if (request.current !== controller) return;
      setItems(previous => {
        const merged = new Map((pageCursor ? previous : []).map(item => [itemId(item), item]));
        for (const item of page.items) merged.set(itemId(item), item);
        return [...merged.values()];
      });
      setCursor(page.nextCursor === pageCursor ? null : page.nextCursor);
      setFailed(undefined);
    }, error => {
      if (request.current !== controller) return;
      const cursorRejected = Boolean(pageCursor && error instanceof ClaimChatError && error.status === 400);
      if (deniedStatus(error)) {
        setItems([]);
        setCursor(null);
      }
      setFailed({ cursor: cursorRejected ? null : pageCursor, error, cursorRejected });
    }).finally(() => {
      if (request.current !== controller) return;
      request.current = null;
      setLoading(null);
    });
  }, [postId, token, response]);

  useLayoutEffect(() => {
    load(null, 'first');
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  const denied = deniedStatus(failed?.error);
  function refresh() {
    if (!denied) load(failed?.cursor ?? null, 'refresh');
  }

  return <Screen>
    <Header title={postHeader ? 'Chi tiết bài viết' : response ? 'Phản hồi đã nhặt được đồ' : 'Yêu cầu nhận đồ'}
      onBack={onBack} />
    <FlatList data={items} keyExtractor={item => itemId(item)} alwaysBounceVertical
      contentContainerStyle={inboxStyles.content}
      accessibilityActions={!denied ? [{ name: 'refresh', label: failed ? 'Thử đọc lại' : 'Làm mới danh sách' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={denied ? undefined : refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListHeaderComponent={<>
        {postHeader}
        {openActive && <View style={styles.card}><Button title="Mở hội thoại trao trả" onPress={openActive} /></View>}
        {failed && <Text accessibilityRole="alert" style={[inboxStyles.status, styles.error]}>
          {requestError(failed.error, failed.cursorRejected ? 'Danh sách đã thay đổi. Vuốt xuống để làm mới.'
            : failed.cursor ? 'Chưa tải được yêu cầu cũ. Vuốt xuống để thử lại.'
            : 'Chưa tải được danh sách yêu cầu. Vuốt xuống để thử lại.')}
        </Text>}
      </>}
      ListEmptyComponent={!loading && !failed ? <Text style={inboxStyles.status}>Chưa có {response ? 'phản hồi' : 'yêu cầu nhận đồ'}.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={inboxStyles.status} color={colors.accent} accessibilityLabel="Đang tải yêu cầu" />
        : undefined}
      renderItem={({ item }) => {
        const status = item.endReason === 'returned' && ['approved', 'accepted'].includes(item.status)
          ? 'Đã trao trả' : statusLabel[item.status];
        const time = displayTime(item.createdAt);
        return <Pressable accessibilityRole="button" accessibilityLabel={`Mở yêu cầu, ${status}, gửi lúc ${time}`}
          onPress={() => select({ postId, claimId: itemId(item), review: true, response })}
          style={({ pressed }) => [inboxStyles.row, pressed && inboxStyles.pressed]}>
          <View style={inboxStyles.avatar}><Icon name="item" color={colors.accent} /></View>
          <Text style={[styles.heading, inboxStyles.title]}>{status}</Text>
          <View style={inboxStyles.metadata}><Text style={styles.muted}>{time}</Text></View>
        </Pressable>;
      }} />
  </Screen>;
}

function ClaimDetail({ token, postId, claimId, review, open, onBack, onLogin }: ClaimSelection & {
  token: string; open: (id: string) => void; onBack: () => void; onLogin: () => void;
}) {
  const read = useCallback(async (signal: AbortSignal) => {
    const claim = await getClaim(token, postId, claimId, signal);
    const questions = review
      ? await getVerificationQuestions(token, postId, true, signal).then(result => result.questions).catch(error => {
        if (signal.aborted || deniedStatus(error)) throw error;
        return [];
      })
      : [];
    return { claim, questions };
  }, [token, postId, claimId, review]);
  const data = useRead(read);
  const request = useWrite();
  const [notice, setNotice] = useState('');
  const current = data.value;
  const claim = current?.claim;

  function refresh() {
    if (data.loading || request.pending) return;
    setNotice('');
    data.refresh();
  }

  function confirm(decision: 'approve' | 'reject') {
    const approves = decision === 'approve';
    const title = approves ? 'Chấp nhận yêu cầu?' : 'Từ chối yêu cầu?';
    const detail = approves ? 'Mở chat riêng và bắt đầu hạn 7 ngày. Bài vẫn hiển thị theo quyền hiện hành, tạm ngừng nhận yêu cầu mới. Các yêu cầu còn hợp lệ sẽ chờ kết quả.' : 'Yêu cầu này sẽ kết thúc.';
    Alert.alert(title, detail, [
      { text: 'Quay lại', style: 'cancel' },
      { text: approves ? 'Chấp nhận và mở hội thoại' : 'Từ chối', onPress: () => {
        setNotice('');
        request.write(signal => decideClaim(token, postId, claimId, { decision }, signal), result => {
          data.replace({ claim: result, questions: current?.questions ?? [] });
          if (approves && result.conversationId) open(result.conversationId);
        }, error => {
          data.clear();
          setNotice(requestError(error, 'Chưa xác nhận được kết quả. Hãy kiểm tra trạng thái yêu cầu.'));
          data.refresh();
        });
      } },
    ]);
  }

  return <Page title="Chi tiết yêu cầu" onBack={onBack}
    refresh={deniedStatus(data.error) ? undefined
      : { pending: data.loading && (!review || Boolean(claim)), disabled: request.pending, run: refresh }}>
    <ReadStatus {...data} loading={data.loading && (!review || !claim)} refresh={refresh} retryButton={false}
      fallback="Chưa tải được yêu cầu. Vuốt xuống để thử lại." />
    {!review && deniedStatus(data.error) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {claim && (review || !data.loading) && <>
      <View style={styles.card}>
        <InteractionStatus value={claim} />
        <Text style={styles.muted}>Gửi lúc {displayTime(claim.createdAt, review ? 'short' : 'medium')}</Text>
      </View>
      {claim.answers.map((answer, index) => <View key={answer.questionId} style={styles.card}>
        <Text style={styles.heading}>{current?.questions.find(question => question.questionId === answer.questionId)?.text
          ?? `Câu trả lời ${index + 1}`}</Text>
        <Text style={styles.body}>{answer.answer}</Text>
      </View>)}
      {claim.conversationId && <Button title="Trò chuyện" tone="primary" disabled={data.loading}
        onPress={() => { if (claim.conversationId) open(claim.conversationId); }} />}
      {review && claim.status === 'pending' && <>
        <Button title="Chấp nhận" tone="primary" disabled={request.pending || data.loading} onPress={() => confirm('approve')} />
        <Button title="Từ chối" disabled={request.pending || data.loading} onPress={() => confirm('reject')} />
      </>}
    </>}
  </Page>;
}

function InteractionStatus({ value }: { value: ClaimSummary | FinderResponse }) {
  const selected = value.status === 'approved' || value.status === 'accepted';
  const endReason = {
    closed: 'Bài đã đóng.',
    returned: 'Món đồ đã được trao trả.',
    expired: 'Đã hết thời gian chờ kết quả trao trả.',
    cancelled: 'Cuộc trao trả đã bị hủy.',
    legacyUnresolved: 'Cuộc trao trả trước đây đã kết thúc.',
  };
  return <>
    <Text style={styles.heading}>{selected && value.endReason === 'returned' ? 'Đã trao trả' : statusLabel[value.status]}</Text>
    {value.heldUntil && <Text style={styles.body}>
      Hạn chờ · {displayTime(value.heldUntil)}. Mục còn hợp lệ quay về Chờ duyệt nếu cuộc trao trả bị hủy trước hạn.
    </Text>}
    {value.endReason && <Text style={styles.body}>{endReason[value.endReason]}</Text>}
  </>;
}

function FinderResponseDetail({ token, postId, claimId, review, open, onBack, onLogin }: ClaimSelection & {
  token: string; open: (id: string) => void; onBack: () => void; onLogin: () => void;
}) {
  const read = useCallback((signal: AbortSignal) => getFinderResponse(token, postId, claimId, signal), [token, postId, claimId]);
  const data = useRead(read);
  const write = useWrite();
  const [notice, setNotice] = useState('');
  const value = data.value;

  function confirm(decision: 'accept' | 'decline') {
    const choosing = decision === 'accept';
    Alert.alert(choosing ? 'Chọn người này để trao đổi?' : 'Từ chối phản hồi?', choosing
      ? 'Mở một chat riêng và bắt đầu hạn 7 ngày. Các phản hồi còn hợp lệ chờ kết quả. Bài tạm ngừng nhận phản hồi mới.'
      : 'Phản hồi sẽ kết thúc và người gửi nhận thông báo.', [
      { text: 'Quay lại', style: 'cancel' },
      { text: choosing ? 'Chấp nhận và mở hội thoại' : 'Từ chối', onPress: () => {
        setNotice('');
        write.write(signal => decideFinderResponse(token, postId, claimId, { decision }, signal), next => {
          data.replace(next);
          if (choosing && next.conversationId) open(next.conversationId);
        }, error => {
          setNotice(requestError(error, 'Chưa xác định được kết quả. Vuốt xuống để kiểm tra.'));
          data.clear();
          data.refresh();
        });
      } },
    ]);
  }

  return <Page title="Chi tiết phản hồi" onBack={onBack}
    refresh={{ pending: data.loading, disabled: write.pending, run: data.refresh }}>
    <ReadStatus {...data} retryButton={false} fallback="Chưa tải được phản hồi. Vuốt xuống để thử lại." />
    {deniedStatus(data.error) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {value && <>
      <View style={styles.card}>
        <InteractionStatus value={value} />
        <Text style={styles.body}>{value.description}</Text>
        <Text style={styles.muted}>Gửi lúc {displayTime(value.createdAt)}</Text>
      </View>
      {value.conversationId && <Button title="Trò chuyện" onPress={() => value.conversationId && open(value.conversationId)} />}
      {review && value.status === 'pending' && <>
        <Button title="Chấp nhận" tone="primary" disabled={write.pending || data.loading} onPress={() => confirm('accept')} />
        <Button title="Từ chối" disabled={write.pending || data.loading} onPress={() => confirm('decline')} />
      </>}
    </>}
  </Page>;
}

function Inbox({ token, onBack, open, openNotifications, tabs }: {
  token: string; onBack: () => void; open: (id: string) => void; openNotifications: () => void; tabs?: ReactNode;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: Error }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);
  const [revision, setRevision] = useState(0);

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
        if (!next) setRevision(value => value + 1);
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
    <Header title="Tin nhắn" onBack={onBack} bordered action={
      <Button title="Thông báo" compact onPress={openNotifications} />
    } />
    <FlatList data={items} keyExtractor={item => item.conversationId}
      initialNumToRender={8} alwaysBounceVertical contentContainerStyle={inboxStyles.content}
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
      renderItem={({ item, index }) => <ConversationRow conversation={item} token={token} revision={revision}
        first={index === 0} last={index === items.length - 1} onOpen={() => open(item.conversationId)} />} />
    {tabs}
  </Screen>;
}

function ConversationRow({ conversation, token, revision, first, last, onOpen }: {
  conversation: Conversation; token: string; revision: number; first: boolean; last: boolean; onOpen: () => void;
}) {
  const item = usePostIdentity(conversation.postId, token, revision);
  const title = item?.title ?? conversation.postTitle ?? 'Món đồ';
  const time = conversationDate(conversation.updatedAt);
  const readOnly = conversation.mode === 'readOnly';
  return <Pressable onPress={onOpen} accessibilityRole="button"
    accessibilityLabel={`Mở hội thoại, ${title}, ${time}${readOnly ? ', Chỉ đọc' : ''}`}
    style={({ pressed }) => [inboxStyles.entry, first && inboxStyles.firstEntry, last && inboxStyles.lastEntry,
      pressed && inboxStyles.pressed]}>
    <ItemThumbnail url={item?.photoUrl} size={54} />
    <View style={inboxStyles.title}>
      <Text style={styles.heading}>{title}</Text>
      {conversation.needsReturnConfirmation && <Text style={styles.muted}>Cần bạn xác nhận</Text>}
    </View>
    <View style={inboxStyles.metadata}>
      <Text style={inboxStyles.time}>{time}</Text>
      {readOnly && <Text style={inboxStyles.badge}>Chỉ đọc</Text>}
    </View>
  </Pressable>;
}

const inboxStyles = StyleSheet.create({
  content: { flexGrow: 1 },
  status: { padding: 18 },
  row: { minHeight: 80, padding: 18, gap: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  entry: { marginHorizontal: 16, minHeight: 81, padding: 12, gap: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderTopWidth: 0 },
  firstEntry: { borderTopLeftRadius: 17, borderTopRightRadius: 17, borderTopWidth: 1 },
  lastEntry: { borderBottomLeftRadius: 17, borderBottomRightRadius: 17 },
  notice: { margin: 16, minHeight: 50, paddingHorizontal: 14, paddingVertical: 8, gap: 10, borderRadius: 14,
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.soft },
  noticePressed: { opacity: 0.65 },
  noticeTitle: { flex: 1, color: colors.accent, fontSize: 14, fontWeight: '700' },
  time: { color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  pressed: { backgroundColor: colors.soft },
  title: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.soft },
  metadata: { alignItems: 'flex-end', gap: 4, maxWidth: '42%' },
  badge: { color: colors.accent, backgroundColor: colors.soft, paddingHorizontal: 8, borderRadius: 10 },
});

const flowStyles = StyleSheet.create({
  screen: { flex: 1 },
  hidden: { ...StyleSheet.absoluteFill, opacity: 0 },
});
function ActivityNotifications({ token, onBack, onLogin, onOpen }: {
  token: string; onBack: () => void; onLogin: () => void; onOpen: (item: Notification) => void;
}) {
  const [items, setItems] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const login = useRef(onLogin);
  login.current = onLogin;
  const load = useCallback((after?: string) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, signal =>
      listNotifications(token, after ?? null, signal))
      .then(page => {
        if (request.current !== controller) return;
        setItems(previous => {
          if (!after) return page.items;
          const merged = new Map(previous.map(item => [item.notificationId, item]));
          for (const item of page.items) merged.set(item.notificationId, item);
          return [...merged.values()];
        });
        setCursor(page.nextCursor);
      }, error => {
        if (request.current !== controller) return;
        if (deniedStatus(error)) setItems([]);
        if (deniedStatus(error) === 401) login.current();
        else setFailed(true);
      })
      .finally(() => {
        if (request.current !== controller) return;
        request.current = null;
        setBusy(false);
      });
  }, [token]);
  useEffect(() => {
    load();
    return () => { request.current?.abort(); request.current = null; };
  }, [load]);
  useHardwareBack(onBack);
  return <Screen>
    <Header title="Thông báo" onBack={onBack} bordered />
    <FlatList data={items} keyExtractor={item => item.notificationId}
      alwaysBounceVertical contentContainerStyle={reminderStyles.list}
      refreshing={busy} onRefresh={() => load()} onEndReached={() => { if (cursor && !failed) load(cursor); }}
      ListEmptyComponent={!busy && !failed ? <Text style={inboxStyles.status}>Chưa có thông báo.</Text> : undefined}
      ListFooterComponent={failed ? <Text accessibilityRole="alert">Vuốt xuống để làm mới.</Text> : undefined}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => onOpen(item)}
        style={({ pressed }) => [reminderStyles.card, pressed && inboxStyles.pressed]}>
        <View style={reminderStyles.icon}><Icon name="notifications" color={colors.accent} size={20} /></View>
        <View style={reminderStyles.copy}>
          <Text style={styles.heading}>{activityLabel(item)}</Text>
          <Text style={inboxStyles.time}>{displayTime(item.createdAt)}</Text>
        </View>
        <Icon name="next" color={colors.accent} size={18} />
      </Pressable>} />
  </Screen>;
}

function activityLabel(item: Notification) {
  const action = item.recipientRole === 'finder' ? 'đã trả đồ' : 'đã nhận đồ';
  if (item.event === 'returnInvitation') return `Đối tác đã xác nhận. Hãy xác nhận bạn ${action}.`;
  if (item.event === 'returnReminder24' || item.event === 'returnReminder12') {
    return `Còn ${item.event === 'returnReminder24' ? 24 : 12} giờ để xác nhận bạn ${action}.`;
  }
  return notificationLabel[item.event] ?? 'Thông báo hoạt động';
}

const notificationLabel: Partial<Record<Notification['event'], string>> = {
  newMessage: 'Tin nhắn mới',
  claimDecision: 'Yêu cầu nhận đồ đã có kết quả',
  finderResponseDecision: 'Phản hồi đã có kết quả',
  returnSelected: 'Bạn đã được chọn để trao đổi',
  returnReminder: 'Nhắc xác nhận trao trả',
  returnCompleted: 'Đã trao trả',
  returnExpired: 'Đã hết hạn trao trả',
  returnCancelledByFinder: 'Người nhặt đã hủy cuộc trao trả',
  returnCancelledByOwner: 'Người mất đã hủy cuộc trao trả',
  itemHeld: 'Đang chờ kết quả trao trả',
  itemReviewResumed: 'Đã trở về Chờ duyệt',
  itemReturned: 'Mục đã hết hiệu lực vì món đồ đã được trao trả',
  itemReturnExpired: 'Mục đã hết thời gian chờ kết quả trao trả',
  itemClosed: 'Bài đã đóng',
};

const reminderStyles = StyleSheet.create({
  list: { flexGrow: 1, padding: 16, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14,
    backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 17 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  copy: { flex: 1, gap: 5 },
});
