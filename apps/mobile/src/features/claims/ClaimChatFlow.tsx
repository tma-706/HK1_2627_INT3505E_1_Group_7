import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/ui/MobileUI';
import {
  ClaimChatError, decideClaim, getClaim, getVerificationQuestions, listConversations, listMyClaims,
  listNotifications, listPostClaims, submitClaim, type ClaimSummary, type Conversation, type Notification,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { conversationDate, deniedStatus, displayTime, Page, ReadStatus, requestError, styles, useHardwareBack, useRead, useWrite, withRequestTimeout } from './ClaimChatUI';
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

export default function ClaimChatFlow({ target, session, onBack, onLogin, initiallyUncertain, onUncertainChange }: {
  target: ClaimChatTarget; session: LocalSession; onBack: () => void; onLogin: () => void;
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
    ? <Notifications token={token} onBack={() => setNotifications(false)} onLogin={onLogin} selectClaim={setSelected} />
    : <Inbox key={token} token={token} onBack={onBack} open={setConversationId}
        openNotifications={() => setNotifications(true)} />;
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
      contentContainerStyle={inboxStyles.content}
      accessibilityActions={!denied ? [{ name: 'refresh', label: failed ? 'Thử đọc lại' : 'Làm mới danh sách' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') refresh(); }}
      refreshing={loading === 'refresh'} onRefresh={denied ? undefined : refresh}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (!loading && !failed && cursor) load(cursor, 'more'); }}
      ListHeaderComponent={failed && <Text accessibilityRole="alert" style={[inboxStyles.status, styles.error]}>
        {requestError(failed.error, failed.cursorRejected ? 'Danh sách đã thay đổi. Vuốt xuống để làm mới.'
          : failed.cursor ? 'Chưa tải được yêu cầu cũ. Vuốt xuống để thử lại.'
          : 'Chưa tải được danh sách yêu cầu. Vuốt xuống để thử lại.')}
      </Text>}
      ListEmptyComponent={!loading && !failed ? <Text style={inboxStyles.status}>Chưa có yêu cầu nhận đồ.</Text> : undefined}
      ListFooterComponent={loading === 'first' || loading === 'more'
        ? <ActivityIndicator style={inboxStyles.status} color={colors.accent} accessibilityLabel="Đang tải yêu cầu" />
        : undefined}
      renderItem={({ item }) => {
        const status = statusLabel[item.status];
        const time = displayTime(item.createdAt);
        return <Pressable accessibilityRole="button" accessibilityLabel={`Mở yêu cầu, ${status}, gửi lúc ${time}`}
          onPress={() => select({ postId, claimId: item.claimId, review: true })}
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
        <Text style={styles.heading}>{statusLabel[claim.status]}</Text>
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

function Inbox({ token, onBack, open, openNotifications }: {
  token: string; onBack: () => void; open: (id: string) => void; openNotifications: () => void;
}) {
  useHardwareBack(onBack);
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ cursor: string | null; error: Error }>();
  const [loading, setLoading] = useState<'first' | 'more' | 'refresh' | null>('first');
  const [revision, setRevision] = useState(0);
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
    <Header title="Tin nhắn" onBack={onBack} bordered />
    <Pressable accessibilityRole="button" accessibilityLabel="Thông báo" onPress={openNotifications}
      style={({ pressed }) => [inboxStyles.notice, pressed && inboxStyles.pressed]}>
      <Icon name="notifications" color={colors.accent} size={20} />
      <Text style={inboxStyles.noticeTitle}>Thông báo</Text>
      <Icon name="next" color={colors.accent} size={18} />
    </Pressable>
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
  </Screen>;
}

function ConversationRow({ conversation, token, revision, first, last, onOpen }: {
  conversation: Conversation; token: string; revision: number; first: boolean; last: boolean; onOpen: () => void;
}) {
  const item = useConversationItem(conversation.postId, token, revision);
  const title = item?.title ?? 'Món đồ';
  const time = conversationDate(conversation.updatedAt);
  const readOnly = conversation.mode === 'readOnly';
  return <Pressable onPress={onOpen} accessibilityRole="button"
    accessibilityLabel={`Mở hội thoại, ${title}, ${time}${readOnly ? ', Chỉ đọc' : ''}`}
    style={({ pressed }) => [inboxStyles.row, inboxStyles.conversationRow, first && inboxStyles.first,
      last && inboxStyles.last, pressed && inboxStyles.pressed]}>
    <ItemThumbnail url={item?.photoUrl} size={54} />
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
  conversationRow: { marginHorizontal: 16, padding: 12, borderWidth: 1, borderTopWidth: 0 },
  first: { borderTopWidth: 1, borderTopLeftRadius: 17, borderTopRightRadius: 17 },
  last: { borderBottomLeftRadius: 17, borderBottomRightRadius: 17 },
  notice: { margin: 16, minHeight: 50, paddingHorizontal: 14, gap: 10, borderRadius: 14,
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.soft },
  noticeTitle: { flex: 1, color: colors.accent, fontSize: 15, fontWeight: '700' },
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
function Notifications({ token, onBack, onLogin, selectClaim }: {
  token: string; onBack: () => void; onLogin: () => void; selectClaim: (claim: ClaimSelection) => void;
}) {
  const [target, setTarget] = useState<{ postId: string; requestId: string }>();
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
        setItems(previous => after ? [...previous, ...page.items] : page.items);
        setCursor(page.nextCursor);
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
  if (target) return <PostReturnScreen key={target.requestId} token={token} postId={target.postId}
    initialRequestId={target.requestId} onBack={() => setTarget(undefined)} onLogin={onLogin} />;
  return <Screen>
    <Header title="Thông báo" onBack={onBack} bordered />
    <FlatList data={items} keyExtractor={item => item.notificationId}
      alwaysBounceVertical contentContainerStyle={notificationStyles.list}
      refreshing={busy} onRefresh={() => load()} onEndReached={() => { if (cursor && !error) load(cursor); }}
      ListFooterComponent={error && <>
        <Text accessibilityRole="alert">{requestError(error.cause, 'Chưa tải được thông báo. Vuốt xuống để thử lại.')}</Text>
        {deniedStatus(error.cause) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
      </>}
      renderItem={({ item }) => {
        const postId = item.postId;
        if (!postId) return null;
        const claim = item.event === 'newClaim';
        if (!claim && item.event !== 'returnReminder') return null;
        const title = claim ? 'Yêu cầu nhận đồ mới' : 'Nhắc xác nhận trao trả';
        const time = displayTime(item.createdAt, claim ? 'medium' : 'short');
        return <Pressable accessibilityRole="button" accessibilityLabel={`${title} · ${time}`}
          onPress={() => claim ? selectClaim({ postId, claimId: item.resourceId, review: true })
            : setTarget({ postId, requestId: item.resourceId })}
          style={({ pressed }) => [notificationStyles.row, pressed && inboxStyles.pressed]}>
          <View style={notificationStyles.icon}>
            <Icon name={claim ? 'item' : 'notifications'} color={colors.accent} size={20} />
          </View>
          <View style={notificationStyles.copy}>
            <Text style={styles.heading}>{title}</Text>
            {!claim && <Text style={styles.muted}>Mở yêu cầu để xem hạn và xác nhận.</Text>}
            <Text style={styles.muted}>{time}</Text>
          </View>
          <Icon name="next" color={colors.accent} size={18} />
        </Pressable>;
      }} />
  </Screen>;
}

const notificationStyles = StyleSheet.create({
  list: { flexGrow: 1, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: 1, borderRadius: 17 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  copy: { flex: 1, gap: 5 },
});
