import { CountBadge } from '../../shared/ui/MainTabs';
import { countUnreadNotifications, isInboxNotification, isNotificationRead, markNotificationRead } from './notification-read-state';
import type { UnreadMessages } from './message-read-state';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/ui/MobileUI';
import {
  cancelConversationMatch, ClaimChatError, decideClaim, getClaim, getConversationVerification, getFinderResponse, getMessagePreview, getVerificationQuestions, listConversations, listMyClaims,
  listNotifications, listPostClaims, submitClaim, type ClaimSummary, type Conversation, type Notification,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { conversationDate, deniedStatus, displayTime, Page, ReadStatus, requestError, styles, useHardwareBack, useRead, useWrite, withRequestTimeout } from './ClaimChatUI';
import { ConversationHeader, ConversationIconButton, ConversationPhoto, MatchConfirmation, conversationColors } from './ConversationDesign';
import ConversationScreen from './ConversationScreen';
import { ItemThumbnail, useConversationItem } from './ConversationItem';
import PostReturnScreen from '../returns/PostReturnScreen';

export type ClaimChatTarget =
  | { screen: 'claim' | 'review'; postId: string }
  | { screen: 'myClaims' | 'inbox' };

type ClaimSelection = { postId: string; claimId: string; review: boolean };

const statusLabel: Record<ClaimSummary['status'], string> = {
  pending: 'Đang chờ', approved: 'Đã chấp nhận', rejected: 'Đã từ chối',
  withdrawn: 'Đã rút', expired: 'Hết hạn', superseded: 'Hết hiệu lực',
};

export default function ClaimChatFlow({ target, session, onBack, onLogin, initiallyUncertain, onUncertainChange, inboxTabs, onOpenMyClaims, unreadMessages }: {
  target: ClaimChatTarget; session: LocalSession; onBack: () => void; onLogin: () => void;
  unreadMessages?: UnreadMessages; inboxTabs?: ReactNode; onOpenMyClaims?: () => void;
  initiallyUncertain: boolean; onUncertainChange: (uncertain: boolean) => void;
}) {
  const [inMyClaims, setInMyClaims] = useState(false);
  const [selected, setSelected] = useState<ClaimSelection>();
  const [conversationId, setConversationId] = useState<string>();
  const [notifications, setNotifications] = useState(false);
  const token = session.accessToken;

  const conversation = conversationId && <ConversationScreen key={conversationId} conversationId={conversationId}
    session={session} onBack={() => setConversationId(undefined)} />;
  const showHistory = target.screen === 'myClaims' || inMyClaims;
  if (target.screen === 'claim' || target.screen === 'myClaims') {
    const formVisible = !showHistory;
    const historyVisible = showHistory && !selected && !conversationId;
    return <>
      {target.screen === 'claim' && <View style={formVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={formVisible ? 'auto' : 'none'} accessibilityElementsHidden={!formVisible}
        importantForAccessibility={formVisible ? 'auto' : 'no-hide-descendants'}>
        <ClaimForm active={formVisible} token={token} postId={target.postId} onBack={onBack} onLogin={onLogin}
          initiallyUncertain={initiallyUncertain} onUncertainChange={onUncertainChange}
          openMyClaims={() => setInMyClaims(true)} />
      </View>}
      {showHistory && <View style={historyVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={historyVisible ? 'auto' : 'none'} accessibilityElementsHidden={!historyVisible}
        importantForAccessibility={historyVisible ? 'auto' : 'no-hide-descendants'}>
        <SentClaimList active={historyVisible} token={token} select={setSelected} onLogin={onLogin}
          sourcePostId={target.screen === 'claim' ? target.postId : undefined}
          onBack={inMyClaims ? () => setInMyClaims(false) : onBack} />
      </View>}
      {selected && !conversationId && <ClaimDetail key={selected.claimId} {...selected} token={token}
        open={setConversationId} onLogin={onLogin} onBack={() => setSelected(undefined)} />}
      {conversation}
    </>;
  }

  if (conversation) return conversation;
  if (selected) return <ClaimDetail key={selected.claimId} {...selected} token={token} open={setConversationId}
    onBack={() => setSelected(undefined)} onLogin={onLogin} />;
  if (target.screen === 'inbox') return notifications
    ? <Notifications token={token} accountId={session.accountId} tabs={inboxTabs} onBack={() => setNotifications(false)} onLogin={onLogin} selectClaim={setSelected} />
    : <Inbox key={token} token={token} accountId={session.accountId} unreadMessages={unreadMessages} onBack={onBack} open={setConversationId}
        openNotifications={() => setNotifications(true)} tabs={inboxTabs} onOpenMyClaims={onOpenMyClaims} />;
  return target.screen === 'review' ? <ClaimReviewList token={token} postId={target.postId}
    select={setSelected} onBack={onBack} /> : null;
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
      contentContainerStyle={sentClaimStyles.list}
      accessibilityActions={!denied ? [{ name: 'refresh', label: 'Làm mới danh sách' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={denied ? undefined : refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListEmptyComponent={!loading && !failed ? <Text style={claimListStyles.status}>Chưa có yêu cầu nhận đồ.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={claimListStyles.status} color={colors.accent} accessibilityLabel="Đang tải yêu cầu" />
        : failed ? <View style={claimListStyles.status}>
          <Text accessibilityRole="alert" style={styles.error}>
            {requestError(failed.error, failed.cursor ? 'Chưa tải được yêu cầu cũ. Vuốt xuống để thử lại.'
              : 'Chưa tải được danh sách yêu cầu. Vuốt xuống để thử lại.')}
          </Text>
          {denied === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
        </View> : undefined}
      renderItem={({ item }) => <SentClaimRow item={item} token={token} sourcePostId={sourcePostId} select={select} />} />
  </Screen>;
}

function SentClaimRow({ item, token, sourcePostId, select }: {
  item: ClaimSummary; token: string; sourcePostId?: string; select: (claim: ClaimSelection) => void;
}) {
  const fallback = item.postId === sourcePostId ? 'Bài đang xem' : 'Bài nhận đồ';
  return <Pressable accessibilityRole="button"
    style={({ pressed }) => [sentClaimStyles.row, pressed && claimListStyles.pressed]}
    onPress={() => select({ postId: item.postId, claimId: item.claimId, review: false })}>
    <SentClaimSummary item={item} token={token} fallback={fallback} />
    <Icon name="next" color={colors.muted} size={18} />
  </Pressable>;
}

const sentTime = new Intl.DateTimeFormat('vi-VN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  timeZone: 'Asia/Ho_Chi_Minh',
});

function SentClaimSummary({ item, token, fallback = 'Bài nhận đồ' }: {
  item: ClaimSummary; token: string; fallback?: string;
}) {
  const post = useConversationItem(item.postId, token);
  const parts = sentTime.formatToParts(new Date(item.createdAt));
  const field = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return <View style={sentClaimStyles.summary}>
    <View style={sentClaimStyles.photo}>
      {post?.photoUrl
        ? <ItemThumbnail url={post.photoUrl} size={60} />
        : <Icon name="item" color={colors.accent} />}
    </View>
    <View style={sentClaimStyles.copy}>
      <Text style={styles.heading}>{post?.title ?? fallback}</Text>
      <Text style={styles.muted}>Gửi {field('day')}/{field('month')} lúc {field('hour')}:{field('minute')}</Text>
      <Text style={sentClaimStyles.badge}>{item.status === 'pending' ? 'Chờ người đăng duyệt' : statusLabel[item.status]}</Text>
    </View>
  </View>;
}

const sentClaimStyles = StyleSheet.create({
  list: { flexGrow: 1, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
    backgroundColor: colors.surface, borderRadius: 17, borderWidth: 1, borderColor: colors.border },
  summary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 60, height: 60, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  copy: { flex: 1, gap: 4 },
  badge: { alignSelf: 'flex-start', color: colors.accent, backgroundColor: colors.soft,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
});

function ClaimReviewList({ token, postId, select, onBack }: {
  token: string; postId: string; select: (claim: ClaimSelection) => void; onBack: () => void;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<ClaimSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: unknown; cursorRejected: boolean }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);

  const load = useCallback((pageCursor: string | null, mode: 'first' | 'more' | 'refresh') => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(mode);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, signal =>
      listPostClaims(token, postId, pageCursor, signal),
    ).then(page => {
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
  }, [postId, token]);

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
    <Header title="Yêu cầu nhận đồ" onBack={onBack} />
    <FlatList data={items} keyExtractor={item => item.claimId} alwaysBounceVertical
      contentContainerStyle={claimListStyles.content}
      accessibilityActions={!denied ? [{ name: 'refresh', label: failed ? 'Thử đọc lại' : 'Làm mới danh sách' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={denied ? undefined : refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListHeaderComponent={failed && <Text accessibilityRole="alert" style={[claimListStyles.status, styles.error]}>
        {requestError(failed.error, failed.cursorRejected ? 'Danh sách đã thay đổi. Vuốt xuống để làm mới.'
          : failed.cursor ? 'Chưa tải được yêu cầu cũ. Vuốt xuống để thử lại.'
          : 'Chưa tải được danh sách yêu cầu. Vuốt xuống để thử lại.')}
      </Text>}
      ListEmptyComponent={!loading && !failed ? <Text style={claimListStyles.status}>Chưa có yêu cầu nhận đồ.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={claimListStyles.status} color={colors.accent} accessibilityLabel="Đang tải yêu cầu" />
        : undefined}
      renderItem={({ item }) => {
        const status = statusLabel[item.status];
        const time = displayTime(item.createdAt);
        return <Pressable accessibilityRole="button" accessibilityLabel={`Mở yêu cầu, ${status}, gửi lúc ${time}`}
          onPress={() => select({ postId, claimId: item.claimId, review: true })}
          style={({ pressed }) => [claimListStyles.row, pressed && claimListStyles.pressed]}>
          <View style={claimListStyles.avatar}><Icon name="item" color={colors.accent} /></View>
          <Text style={[styles.heading, claimListStyles.title]}>{status}</Text>
          <View style={claimListStyles.metadata}><Text style={styles.muted}>{time}</Text></View>
        </Pressable>;
      }} />
  </Screen>;
}

function ClaimDetail({ token, postId, claimId, review, open, onBack, onLogin }: ClaimSelection & {
  token: string; open: (id: string) => void; onBack: () => void; onLogin: () => void;
}) {
  const read = useCallback(async (signal: AbortSignal) => {
    const claim = await getClaim(token, postId, claimId, signal);
    const needsQuestions = claim.answers.some(answer => !answer.questionText);
    const questions = !needsQuestions ? [] : await (review
      ? getVerificationQuestions(token, postId, true, signal).then(result => result.questions)
      : claim.conversationId
        ? getConversationVerification(token, claim.conversationId, signal)
          .then(result => result.pairs.map(pair => ({ questionId: pair.questionId, text: pair.questionText })))
        : Promise.resolve([])
    ).catch(error => {
      if (signal.aborted || (review && deniedStatus(error))) throw error;
      return [];
    });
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
    const detail = approves ? 'Bài sẽ ngừng nhận yêu cầu và hai bạn có thể trò chuyện.' : 'Yêu cầu này sẽ kết thúc.';
    Alert.alert(title, detail, [
      { text: 'Quay lại', style: 'cancel' },
      { text: approves ? 'Chấp nhận' : 'Từ chối', onPress: () => {
        setNotice('');
        request.write(signal => decideClaim(token, postId, claimId, { decision }, signal), result => {
          data.replace({ claim: result, questions: current?.questions ?? [] });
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
    {deniedStatus(data.error) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {claim && (review || !data.loading) && <>
      <View style={styles.card}>
        {review ? <>
          <Text style={styles.heading}>{statusLabel[claim.status]}</Text>
          <Text style={styles.muted}>Gửi lúc {displayTime(claim.createdAt, 'short')}</Text>
        </> : <SentClaimSummary item={claim} token={token} />}
      </View>
      {!review && <Text accessibilityRole="header" style={styles.heading}>Câu trả lời đã gửi</Text>}
      {claim.answers.map((answer, index) => {
        const question = answer.questionText
          ?? current?.questions.find(question => question.questionId === answer.questionId)?.text;
        return <View key={answer.questionId} style={styles.card}>
          <Text style={styles.heading}>{question ?? `Câu hỏi ${index + 1}`}</Text>
          {!question && <Text style={styles.muted}>Chưa có nội dung câu hỏi trong dữ liệu yêu cầu.</Text>}
          <Text style={styles.body}>{answer.answer}</Text>
        </View>;
      })}
      {claim.conversationId && <Button title="Trò chuyện" tone="primary" disabled={data.loading}
        onPress={() => { if (claim.conversationId) open(claim.conversationId); }} />}
      {review && claim.status === 'pending' && <>
        <Button title="Chấp nhận" tone="primary" disabled={request.pending || data.loading} onPress={() => confirm('approve')} />
        <Button title="Từ chối" disabled={request.pending || data.loading} onPress={() => confirm('reject')} />
      </>}
    </>}
  </Page>;
}

function Inbox({ token, onBack, open, openNotifications, tabs, onOpenMyClaims, accountId, unreadMessages }: {
  tabs?: ReactNode; onOpenMyClaims?: () => void; accountId: string; unreadMessages?: UnreadMessages;
  token: string; onBack: () => void; open: (id: string) => void; openNotifications: () => void;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: Error }>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const request = useRef<AbortController | null>(null);
  const cancellation = useWrite();
  const [cancelError, setCancelError] = useState('');
  const [menu, setMenu] = useState<{ id: string; y: number }>();
  const [cancelTarget, setCancelTarget] = useState<string>();
  const [unseen, setUnseen] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    function refreshCount() {
      if (AppState.currentState !== 'active') return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void withRequestTimeout(controller, gatewayReadTimeoutMs, signal => countUnreadNotifications(accountId, token, signal))
        .then(count => { if (!controller.signal.aborted) setUnseen(count); }).catch(() => {});
    }
    refreshCount();
    const timer = setInterval(refreshCount, 25_000);
    return () => { request?.abort(); clearInterval(timer); };
  }, [accountId, token, revision]);
  const { height } = useWindowDimensions();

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
  function cancelMatch(id: string) {
    setCancelError('');
    cancellation.write(signal => cancelConversationMatch(token, id, signal), conversation => {
      request.current?.abort();
      request.current = null;
      setItems(previous => [conversation, ...previous.filter(item => item.conversationId !== id)]);
      load(null, 'refresh');
    }, error => {
      setCancelError(requestError(error, 'Chưa xác nhận được việc hủy. Hãy tải lại danh sách hoặc thử lại.'));
      request.current?.abort();
      request.current = null;
      load(null, 'refresh');
    });
  }
  return <Screen style={inboxStyles.screen}>
    <ConversationHeader title="Tin nhắn" onBack={onBack}>
      <ConversationIconButton label={unseen ? `Thông báo, ${unseen} chưa xem` : 'Thông báo'} onPress={openNotifications}>
        <Icon name="notifications" color={conversationColors.wine} size={26} />
        {unseen > 0 && <CountBadge count={unseen} />}
      </ConversationIconButton>
    </ConversationHeader>
    {!!cancelError && <Text accessibilityRole="alert" style={styles.error}>{cancelError}</Text>}
    <FlatList data={items} keyExtractor={item => item.conversationId}
      alwaysBounceVertical keyboardShouldPersistTaps="handled" contentContainerStyle={inboxStyles.content}
      accessibilityActions={[{ name: 'refresh', label: 'Làm mới danh sách' }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListEmptyComponent={!loading && !failed ? <Text style={inboxStyles.status}>Chưa có hội thoại.</Text> : undefined}
      ListFooterComponent={<>{loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={inboxStyles.status} color={colors.accent} accessibilityLabel="Đang tải hội thoại" />
        : failed ? <Text accessibilityRole="alert" style={[inboxStyles.status, styles.error]}>
          {requestError(failed.error, 'Chưa tải được hội thoại. Vuốt xuống để thử lại.')}
        </Text> : undefined}
        {onOpenMyClaims && <Button title="Yêu cầu của tôi" tone="plain" onPress={onOpenMyClaims} />}
      </>}
      renderItem={({ item }) => <ConversationRow conversation={item} token={token} unread={unreadMessages?.[item.conversationId] ?? 0} revision={revision}
        selected={menu?.id === item.conversationId} onOpen={() => open(item.conversationId)}
        onActions={item.canCancelMatch && !cancellation.pending
          ? y => setMenu({ id: item.conversationId, y }) : undefined} />} />
    {tabs}
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={() => setMenu(undefined)}>
      <View style={inboxStyles.menuSurface}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => setMenu(undefined)} />
        {menu && <Pressable accessibilityRole="button" style={[inboxStyles.menu,
          { top: Math.max(8, Math.min(menu.y - 18, height - 100)) }]}
          onPress={() => { setCancelTarget(menu.id); setMenu(undefined); }}>
          <View style={inboxStyles.menuPointer} />
          <Text style={inboxStyles.menuText}>Hủy ghép cặp</Text>
        </Pressable>}
      </View>
    </Modal>
    <MatchConfirmation visible={!!cancelTarget} onClose={() => setCancelTarget(undefined)} onConfirm={() => {
      if (cancelTarget && items.some(item => item.conversationId === cancelTarget && item.canCancelMatch)) {
        cancelMatch(cancelTarget);
      }
      setCancelTarget(undefined);
    }} />
  </Screen>;
}

function ConversationRow({ conversation, token, unread, revision, selected, onOpen, onActions }: {
  conversation: Conversation; token: string; unread: number; revision: number; selected: boolean;
  onOpen: () => void; onActions?: (y: number) => void;
}) {
  const row = useRef<ComponentRef<typeof Pressable>>(null);
  const post = useConversationItem(conversation.postId, token, revision);
  const [preview, setPreview] = useState<string>();
  const cancelled = conversation.readOnlyReason === 'matchCancelled';
  const { conversationId, updatedAt } = conversation;
  useEffect(() => {
    setPreview(undefined);
    if (cancelled) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    void getMessagePreview(token, conversationId, controller.signal).then(value => {
      if (!controller.signal.aborted) setPreview(value);
    }).catch(() => {}).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [token, conversationId, updatedAt, cancelled, revision]);
  const title = post?.title ?? conversation.postTitle ?? (conversation.interactionType === 'claim' ? 'Yêu cầu nhận đồ' : 'Phản hồi tìm đồ');
  const subtitle = cancelled ? 'Đã hủy ghép cặp' : preview;
  const readOnly = conversation.mode === 'readOnly';
  const showActions = () => row.current?.measureInWindow((_x, y, _width, height) => onActions?.(y + height));
  return <Pressable ref={row} onPress={onOpen} onLongPress={onActions && showActions} accessibilityRole="button"
    accessibilityActions={onActions ? [{ name: 'conversationActions', label: 'Thao tác hội thoại' }] : undefined}
    onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'conversationActions') showActions(); }}
    accessibilityLabel={['Mở hội thoại', title, readOnly && 'Chỉ đọc', subtitle, conversationDate(updatedAt)].filter(Boolean).join(', ')}
    style={({ pressed }) => [inboxStyles.row, (pressed || selected) && inboxStyles.pressed]}>
    <ConversationPhoto uri={post?.photoUrl} size={72} />
    <View style={inboxStyles.title}>
      <View style={inboxStyles.titleLine}>
        <Text numberOfLines={1} style={inboxStyles.rowTitle}>{title}</Text>
        {readOnly && <Text style={inboxStyles.badge}>Chỉ đọc</Text>}
        {unread > 0 && <Text style={inboxStyles.badge}>{unread > 99 ? '99+' : unread}</Text>}
      </View>
      {subtitle && <Text numberOfLines={1} style={inboxStyles.subtitle}>{subtitle}</Text>}
    </View>
    <Icon name="next" color={conversationColors.wine} size={15} />
  </Pressable>;
}

const inboxStyles = StyleSheet.create({
  screen: { backgroundColor: conversationColors.canvas },
  content: { flexGrow: 1, paddingHorizontal: 11, paddingTop: 19, paddingBottom: 18, gap: 13 },
  status: { padding: 18 },
  row: { minHeight: 92, padding: 10, borderRadius: 20, gap: 11, flexDirection: 'row',
    alignItems: 'center', backgroundColor: conversationColors.card },
  pressed: { backgroundColor: conversationColors.selected },
  title: { flex: 1, gap: 5 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowTitle: { flexShrink: 1, color: conversationColors.ink, fontWeight: '800', fontSize: 17 },
  subtitle: { color: conversationColors.muted, fontSize: 15 },
  badge: { color: conversationColors.wine, backgroundColor: conversationColors.selected, paddingHorizontal: 7,
    paddingVertical: 2, borderRadius: 12, fontWeight: '600', fontSize: 12 },
  menuSurface: { flex: 1 },
  menu: { position: 'absolute', left: '24%', right: 24, minHeight: 55, padding: 14, justifyContent: 'center',
    borderRadius: 12, backgroundColor: conversationColors.canvas, elevation: 9 },
  menuPointer: { position: 'absolute', top: -6, left: '35%', width: 13, height: 13,
    backgroundColor: conversationColors.canvas, transform: [{ rotate: '45deg' }] },
  menuText: { color: conversationColors.wine, fontWeight: '700', fontSize: 17, textAlign: 'center' },
});

const claimListStyles = StyleSheet.create({
  content: { flexGrow: 1, paddingTop: 8 },
  status: { padding: 18 },
  row: { minHeight: 80, padding: 18, gap: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pressed: { backgroundColor: colors.soft },
  title: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.soft },
  metadata: { alignItems: 'flex-end', gap: 4, maxWidth: '42%' },
});

const flowStyles = StyleSheet.create({
  screen: { flex: 1 },
  hidden: { ...StyleSheet.absoluteFill, opacity: 0 },
});
function Notifications({ token, accountId, tabs, onBack, onLogin, selectClaim }: {
  token: string; accountId: string; tabs?: ReactNode; onBack: () => void; onLogin: () => void; selectClaim: (claim: ClaimSelection) => void;
}) {
  const [target, setTarget] = useState<{ postId: string; requestId: string; response?: boolean }>();
  const [items, setItems] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<{ cause: unknown }>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const load = useCallback((after: string | null = null) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(undefined);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, signal => listNotifications(token, after, signal))
      .then(page => {
        if (request.current !== controller) return;
        setItems(previous => [...new Map([...(after ? previous : []), ...page.items.filter(isInboxNotification)]
          .map(item => [item.notificationId, item])).values()]);
        setCursor(page.nextCursor === after ? null : page.nextCursor);
      }, cause => {
        if (request.current !== controller) return;
        if (deniedStatus(cause)) { setItems([]); setCursor(null); }
        setError({ cause });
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
  useHardwareBack(() => target ? setTarget(undefined) : onBack());
  if (target?.response) return <FinderResponseDetail token={token} {...target} onBack={() => setTarget(undefined)} />;
  if (target) return <PostReturnScreen key={target.requestId} token={token} postId={target.postId}
    initialRequestId={target.requestId} onBack={() => setTarget(undefined)} onLogin={onLogin} />;
  return <Screen style={inboxStyles.screen}>
    <ConversationHeader title="Thông báo" onBack={onBack} />
    <FlatList data={items} keyExtractor={item => item.notificationId}
      alwaysBounceVertical contentContainerStyle={notificationStyles.list}
      refreshing={busy} onRefresh={() => load()} onEndReached={() => { if (cursor && !error) load(cursor); }}
      ListEmptyComponent={!busy && !error ? <Text style={styles.muted}>Chưa có thông báo.</Text> : undefined}
      ListFooterComponent={error && <>
        <Text accessibilityRole="alert">{requestError(error.cause, 'Chưa tải được thông báo. Vuốt xuống để thử lại.')}</Text>
        {deniedStatus(error.cause) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
      </>}
      renderItem={({ item }) => {
        const postId = item.postId;
        if (!postId) return null;
        const claim = item.event === 'newClaim';
        const response = item.event === 'newFinderResponse';
        const unseen = !isNotificationRead(accountId, item);
        const title = claim ? 'Yêu cầu mới cho bài nhặt' : response ? 'Yêu cầu mới cho bài mất'
          : item.reminderHours ? `Nhắc xác nhận sau ${item.reminderHours} giờ` : 'Nhắc xác nhận trao trả';
        const time = displayTime(item.createdAt, 'short');
        return <Pressable accessibilityRole="button" accessibilityLabel={[title, unseen && 'Chưa xem', time].filter(Boolean).join(', ')}
          onPress={() => {
            markNotificationRead(accountId, item);
            setItems(previous => previous.map(entry => entry.notificationId === item.notificationId ? { ...entry, read: true } : entry));
            if (claim) selectClaim({ postId, claimId: item.resourceId, review: true });
            else setTarget({ postId, requestId: item.resourceId, response });
          }}
          style={({ pressed }) => [notificationStyles.row, unseen && notificationStyles.unseen, pressed && claimListStyles.pressed]}>
          <View style={notificationStyles.icon}>
            <Icon name={claim || response ? 'item' : 'notifications'} color={colors.accent} size={22} />
          </View>
          <View style={notificationStyles.copy}>
            <View style={notificationStyles.titleLine}>
              {unseen && <View style={notificationStyles.dot} />}
              <Text style={[styles.heading, notificationStyles.title]}>{title}</Text>
            </View>
            {!!item.postTitle && <Text style={styles.muted}>{item.postTitle}</Text>}
            {!claim && !response && <Text style={styles.muted}>Đang chờ bạn xác nhận</Text>}
            <Text style={styles.muted}>{time}</Text>
          </View>
          <Icon name="next" color={colors.accent} size={18} />
        </Pressable>;
      }} />
    {tabs}
  </Screen>;
}

function FinderResponseDetail({ token, postId, requestId, onBack }: {
  token: string; postId: string; requestId: string; onBack: () => void;
}) {
  const read = useCallback((signal: AbortSignal) => getFinderResponse(token, postId, requestId, signal), [token, postId, requestId]);
  const data = useRead(read);
  return <Page title="Chi tiết yêu cầu" onBack={onBack}>
    <ReadStatus {...data} fallback="Chưa tải được yêu cầu." />
    {data.value && <View style={styles.card}>
      <Text style={styles.heading}>Phản hồi tìm đồ</Text>
      <Text style={styles.body}>{data.value.description}</Text>
      <Text style={styles.muted}>Gửi lúc {displayTime(data.value.createdAt)}</Text>
    </View>}
  </Page>;
}

const notificationStyles = StyleSheet.create({
  list: { flexGrow: 1, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: conversationColors.card,
    borderColor: colors.border, borderWidth: 1, borderRadius: 17 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  copy: { flex: 1, gap: 5 },
  unseen: { backgroundColor: conversationColors.selected },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: conversationColors.wine },
});
