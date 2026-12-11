import PostReturnScreen, { type ReturnActions } from '../returns/PostReturnScreen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import {
  cancelConversationMatch, ClaimChatError, getConversation, getConversationVerification, listMessages, reportMessage, sendMessage, type ReportReason, type ReportReceipt, type Conversation, type Message,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { displayTime, Page, requestError, showConversationActions, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';
import { latestHistory, type History } from './conversation-history';

const refreshMs = 4_000;
const maximumMessageLength = 2_000;

export default function ConversationScreen({ conversationId, session, onBack }: {
  conversationId: string; session: LocalSession; onBack: () => void;
}) {
  const [reportTarget, setReportTarget] = useState<string>();
  const [showReturn, setShowReturn] = useState(false);
  useHardwareBack(() => showReturn ? setShowReturn(false) : reportTarget ? setReportTarget(undefined) : onBack());
  const token = session.accessToken;
  const [history, setHistory] = useState<History>();
  const [readError, setReadError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [writeNotice, setWriteNotice] = useState('');
  const [uncertainAfter, setUncertainAfter] = useState<number>();
  const [lastRead, setLastRead] = useState(0);
  const list = useRef<FlatList<Message>>(null);
  const followLatest = useRef(true);
  const scrollLatest = useRef(true);
  const readVersion = useRef(0);
  const readRequest = useRef<AbortController | null>(null);
  const [verification, setVerification] = useState<Awaited<ReturnType<typeof getConversationVerification>>>();
  const [verificationError, setVerificationError] = useState(false);
  const retryPage = useRef<string | null>(null);
  const request = useWrite();

  const read = useCallback((cursor: string | null = null, silent = false) => {
    if (readRequest.current) return;
    const controller = new AbortController();
    const version = ++readVersion.current;
    readRequest.current = controller;
    if (cursor) setLoadingOlder(true);
    else if (!silent) setLoading(true);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, async signal => {
      const page = await listMessages(token, conversationId, cursor, signal);
      if (cursor) return { page };
      const conversation = await getConversation(token, conversationId, signal);
      const verification = await getConversationVerification(token, conversationId, signal)
        .then(value => ({ value }), (error: unknown) => {
          if (error instanceof ClaimChatError && [401, 403, 404].includes(error.status)) throw error;
          return { value: undefined };
        });
      return { page, conversation, verification };
    }).then(({ page, conversation, verification }) => {
      if (readRequest.current !== controller) return;
      retryPage.current = null;
      setReadError(undefined);
      if (conversation) {
        scrollLatest.current ||= followLatest.current;
        setHistory(previous => latestHistory(previous, conversation, page));
        setVerification(verification?.value);
        setVerificationError(!verification?.value || verification.value.state === 'unavailable');
        setLastRead(version);
      } else {
        setHistory(previous => {
          if (!previous) return previous;
          const existing = new Set(previous.messages.map(message => message.messageId));
          return { ...previous, messages: [...previous.messages, ...page.items.filter(message => !existing.has(message.messageId))],
            olderCursor: page.nextCursor };
        });
      }
    }).catch((error: Error) => {
      if (readRequest.current !== controller) return;
      const status = error instanceof ClaimChatError ? error.status : undefined;
      const denied = status === 401 || status === 403 || status === 404;
      retryPage.current = denied || status === 400 ? null : cursor;
      if (denied) {
        setHistory(undefined);
        setVerification(undefined);
        setVerificationError(false);
      }
      setReadError(error);
    }).finally(() => {
      if (readRequest.current !== controller) return;
      readRequest.current = null;
      setLoading(false);
      setLoadingOlder(false);
    });
  }, [token, conversationId]);

  useEffect(() => {
    read();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !retryPage.current) read(null, true);
    }, refreshMs);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active' && !retryPage.current) read(null, true);
    });
    return () => {
      clearInterval(timer);
      foreground.remove();
      readRequest.current?.abort();
      readRequest.current = null;
    };
  }, [read]);

  const text = draft.trim();
  const tooLong = Array.from(text).length > maximumMessageLength;
  const writable = history?.conversation.mode === 'readWrite' && !readError;

  function send() {
    if (!text || tooLong || !writable || uncertainAfter !== undefined) return;
    setWriteNotice('');
    request.write(signal => sendMessage(token, conversationId, { text }, signal), message => {
      setDraft('');
      scrollLatest.current = true;
      setHistory(previous => previous && !previous.messages.some(item => item.messageId === message.messageId)
        ? { ...previous, messages: [message, ...previous.messages] } : previous);
      read(null, true);
    }, error => {
      const uncertain = !(error instanceof ClaimChatError) || error.status >= 500;
      if (uncertain) setUncertainAfter(readVersion.current);
      setWriteNotice(requestError(error, uncertain
        ? 'Chưa xác nhận được tin đã gửi. Hãy tải lại và kiểm tra lịch sử trước khi soạn tin mới.'
        : 'Chưa gửi được tin. Hãy kiểm tra trạng thái hội thoại.'));
      read();
    });
  }

  function cancelMatch() {
    setWriteNotice('');
    request.write(signal => cancelConversationMatch(token, conversationId, signal), conversation => {
      readRequest.current?.abort();
      readRequest.current = null;
      setReadError(undefined);
      setHistory(previous => previous && { ...previous, conversation });
      setDraft('');
      read();
    }, error => {
      setWriteNotice(requestError(error, 'Chưa xác nhận được việc hủy. Hãy tải lại hội thoại hoặc thử lại.'));
      read();
    });
  }

  function startNewMessage() {
    setWriteNotice('');
    setDraft('');
    setUncertainAfter(undefined);
  }

  const returnActions = (history?.conversation as (Conversation & { returnActions?: ReturnActions }) | undefined)?.returnActions;
  if (showReturn && history && returnActions) return <PostReturnScreen key={conversationId} token={token}
    postId={history.conversation.postId} initialActions={returnActions}
    readActions={async signal => ((await getConversation(token, conversationId, signal)) as Conversation & { returnActions?: ReturnActions }).returnActions}
    onLogin={() => { setHistory(undefined); setShowReturn(false); onBack(); }}
    onBack={() => { setShowReturn(false); void read(); }} />;

  if (reportTarget && history?.messages.some(item => item.messageId === reportTarget)) {
    return <MessageReport token={token} conversationId={conversationId} messageId={reportTarget}
      onBack={() => setReportTarget(undefined)} onDenied={error => {
        setReportTarget(undefined);
        setHistory(undefined);
        setVerification(undefined);
        setVerificationError(false);
        setDraft('');
        setWriteNotice('');
        setReadError(error);
      }} />;
  }
  return <Screen>
    <Header title="Trò chuyện" onBack={onBack} action={history?.conversation.canCancelMatch && !readError
      ? <Button title="⋯" accessibilityLabel="Thao tác hội thoại" disabled={request.pending}
        onPress={() => showConversationActions(cancelMatch)} /> : undefined} />
    <FlatList ref={list} data={history ? [...history.messages].reverse() : []} keyExtractor={message => message.messageId}
      refreshing={loading} onRefresh={() => read(retryPage.current)}
      maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
      onScroll={event => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
        followLatest.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 72;
      }}
      scrollEventThrottle={32}
      onContentSizeChange={() => {
        if (!scrollLatest.current || !history) return;
        scrollLatest.current = false;
        list.current?.scrollToEnd({ animated: false });
      }}
      keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
      ListHeaderComponent={<>
        {(returnActions?.canStartReturn || returnActions?.activeReturnRequestId) &&
          <Button title="Trao trả" onPress={() => setShowReturn(true)} />}
        {readError && <Text accessibilityRole="alert" style={styles.error}>
          {requestError(readError, 'Chưa tải được tin nhắn. Vuốt xuống để thử lại.')}
        </Text>}
        {history?.conversation.mode === 'readOnly' && <Text style={styles.muted}>{history.conversation.readOnlyReason === 'matchCancelled'
          ? 'Đã hủy ghép cặp. Hội thoại chỉ đọc.' : 'Hội thoại chỉ đọc.'}</Text>}
        {loadingOlder && <ActivityIndicator accessibilityLabel="Đang tải tin cũ" color={colors.accent} />}
        {history?.olderCursor && !readError && !loadingOlder && <Button title="Xem tin nhắn cũ hơn"
          disabled={loading} onPress={() => read(history.olderCursor)} />}
        {verificationError && <Text accessibilityRole="alert" style={styles.error}>
          Chưa tải được nội dung xác minh. Vuốt xuống để thử lại.
        </Text>}
        {!history?.olderCursor && verification?.pairs.map(pair => <View key={pair.questionId} style={chatStyles.pair}>
          <View style={[styles.card, chatStyles.message, verification.viewerRole === 'postAuthor' ? chatStyles.own : chatStyles.other]}>
            <Text style={styles.heading}>Câu hỏi xác minh</Text><Text style={styles.body}>{pair.questionText}</Text>
          </View>
          <View style={[styles.card, chatStyles.message, verification.viewerRole === 'claimant' ? chatStyles.own : chatStyles.other]}>
            <Text style={styles.heading}>Câu trả lời</Text><Text style={styles.body}>{pair.answerText}</Text>
          </View>
        </View>)}
        {history?.messages.length === 0 && <Text style={styles.muted}>Chưa có tin nhắn trao đổi.</Text>}
      </>}
      renderItem={({ item }) => {
        const own = item.senderId === session.accountId;
        return <View style={[styles.card, chatStyles.message, own ? chatStyles.own : chatStyles.other]}>
          <Text style={styles.muted}>{own ? 'Bạn' : 'Đối tác'} · {displayTime(item.sentAt)}</Text>
          <Text style={styles.body} selectable>{item.text}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Báo cáo tin nhắn"
            onPress={() => setReportTarget(item.messageId)} style={chatStyles.reportButton}>
            <Text style={styles.muted}>⋯</Text>
          </Pressable>
        </View>;
      }} />
    <View style={chatStyles.composer}>
      {!!writeNotice && <Text accessibilityRole="alert" style={styles.error}>{writeNotice}</Text>}
      {writable && uncertainAfter !== undefined && <Button title="Soạn tin mới"
        disabled={lastRead <= uncertainAfter} onPress={startNewMessage} />}
      {writable && uncertainAfter === undefined && <>
        <TextInput multiline style={styles.input} editable={!request.pending}
          accessibilityLabel="Tin nhắn" placeholder="Nhập tin nhắn" value={draft} onChangeText={setDraft} />
        {tooLong && <Text accessibilityRole="alert" style={styles.error}>Tin nhắn tối đa 2.000 ký tự.</Text>}
        <Button title={request.pending ? 'Đang gửi…' : 'Gửi tin nhắn'} tone="primary"
          disabled={request.pending || !text || tooLong} onPress={send} />
      </>}
    </View>
  </Screen>;
}

const reasons: Record<ReportReason, string> = {
  spam: 'Tin nhắn rác', fraud: 'Lừa đảo', harmfulContent: 'Nội dung gây hại', other: 'Khác',
};

function MessageReport({ token, conversationId, messageId, onBack, onDenied }: {
  token: string; conversationId: string; messageId: string; onBack: () => void; onDenied: (error: ClaimChatError) => void;
}) {
  const request = useWrite();
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<ReportReceipt>();
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState('');
  function send() {
    if (!reason || uncertain) return;
    setNotice('');
    request.write(signal => reportMessage(token, conversationId, messageId, {
      reason, ...(note.trim() && { note: note.trim() }),
    }, signal), setReceipt, error => {
      if (error instanceof ClaimChatError && [401, 403, 404].includes(error.status)) {
        onDenied(error);
        return;
      }
      const unknown = !(error instanceof ClaimChatError) || error.status >= 500;
      setUncertain(unknown);
      setNotice(requestError(error, unknown ? 'Chưa xác nhận được báo cáo.' : 'Chưa gửi được báo cáo.'));
    });
  }
  return <Page title={receipt ? 'Đã tiếp nhận báo cáo' : 'Báo cáo tin nhắn'} onBack={onBack}>
    {receipt ? <>
      <Text style={styles.body}>Mã biên nhận {receipt.reportId}</Text>
      <Text style={styles.muted}>{displayTime(receipt.createdAt)}</Text>
      <Button title="Về hội thoại" onPress={onBack} />
    </> : <>
      <Text style={styles.heading}>Lý do báo cáo</Text>
      {(Object.keys(reasons) as ReportReason[]).map(value => <Pressable key={value}
        accessibilityRole="radio" accessibilityState={{ checked: value === reason }}
        onPress={() => setReason(value)} disabled={request.pending || uncertain}
        style={[styles.card, value === reason && chatStyles.own]}>
        <Text style={styles.body}>{reasons[value]}</Text>
      </Pressable>)}
      <TextInput style={styles.input} multiline value={note} onChangeText={setNote}
        accessibilityLabel="Ghi chú (không bắt buộc)" placeholder="Ghi chú (không bắt buộc)"
        editable={!request.pending && !uncertain} />
      {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
      <Button title={request.pending ? 'Đang gửi…' : 'Gửi báo cáo'} tone="primary"
        disabled={!reason || request.pending || uncertain} onPress={send} />
    </>}
  </Page>;
}

const chatStyles = StyleSheet.create({
  composer: { paddingHorizontal: 18, paddingBottom: 12, gap: 8 },
  pair: { gap: 8 },
  reportButton: { minWidth: 48, minHeight: 48, alignSelf: 'flex-end', alignItems: 'center', justifyContent: 'center' },
  message: { maxWidth: '90%' },
  own: { alignSelf: 'flex-end', backgroundColor: colors.soft },
  other: { alignSelf: 'flex-start' },
});
