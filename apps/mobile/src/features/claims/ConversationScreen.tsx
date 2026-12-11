import PostReturnScreen from '../returns/PostReturnScreen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/ui/MobileUI';
import {
  ClaimChatError, getConversation, getConversationVerification, listMessages, sendMessage, type Message,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { conversationDate, displayTime, requestError, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';
import { latestHistory, type History } from './conversation-history';
import { ItemThumbnail, useConversationItem } from './ConversationItem';

const refreshMs = 4_000;
const maximumMessageLength = 2_000;

export default function ConversationScreen({ conversationId, session, onBack }: {
  conversationId: string; session: LocalSession; onBack: () => void;
}) {
  const [showReturn, setShowReturn] = useState(false);
  useHardwareBack(() => showReturn ? setShowReturn(false) : onBack());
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
  const browseOlder = useRef(false);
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
        setHistory(previous => latestHistory(previous, conversation, page));
        setVerification(verification?.value);
        setVerificationError(!verification?.value || verification.value.state === 'unavailable');
        setLastRead(version);
      } else {
        setHistory(previous => {
          if (!previous) return previous;
          const existing = new Set(previous.messages.map(message => message.messageId));
          return { ...previous, messages: [...previous.messages, ...page.items.filter(message => !existing.has(message.messageId))],
            olderCursor: page.nextCursor === cursor ? null : page.nextCursor };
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
      list.current?.scrollToOffset({ offset: 0, animated: true });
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

  function startNewMessage() {
    setWriteNotice('');
    setDraft('');
    setUncertainAfter(undefined);
  }

  const returnActions = history?.conversation.returnActions;
  const item = useConversationItem(history?.conversation.postId, token, history?.conversation.mode);
  const messages = history?.messages ?? [];
  const sendDisabled = request.pending || !text || tooLong;

  function loadOlder() {
    if (history?.olderCursor && !readError && !loading && !loadingOlder) read(history.olderCursor);
  }
  if (showReturn && history && returnActions) return <PostReturnScreen key={conversationId} token={token}
    postId={history.conversation.postId} initialActions={returnActions}
    postType={history.conversation.interactionType === 'claim' ? 'found' : 'lost'}
    readActions={async signal => (await getConversation(token, conversationId, signal)).returnActions}
    onLogin={() => { setHistory(undefined); setShowReturn(false); onBack(); }}
    onBack={() => { setShowReturn(false); void read(); }} />;

  return <Screen>
    <Header title={item?.title ?? 'Món đồ'} onBack={onBack} bordered leading={<ItemThumbnail url={item?.photoUrl} size={40} />}
      action={(returnActions?.canStartReturn || returnActions?.activeReturnRequestId) &&
        <Button title="Trao trả" compact onPress={() => setShowReturn(true)} />} />
    <KeyboardAvoidingView style={chatStyles.body} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {readError && <Text accessibilityRole="alert" style={chatStyles.readNotice}>
        {requestError(readError, 'Chưa tải được tin nhắn. Vuốt xuống để thử lại.')}
      </Text>}
      {history?.conversation.mode === 'readOnly' && <Text style={chatStyles.readOnly}>Hội thoại chỉ đọc.</Text>}
      <FlatList ref={list} inverted data={messages} keyExtractor={message => message.messageId}
        refreshing={loading} onRefresh={() => read(retryPage.current)}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 72 }}
        accessibilityActions={[
          { name: 'refresh', label: 'Làm mới hội thoại' },
          ...(history?.olderCursor && !readError ? [{ name: 'older', label: 'Tải tin nhắn cũ hơn' }] : []),
        ]}
        onAccessibilityAction={event => {
          if (event.nativeEvent.actionName === 'older') loadOlder();
          if (event.nativeEvent.actionName === 'refresh') read(retryPage.current);
        }}
        onScrollBeginDrag={() => { browseOlder.current = true; }}
        onScroll={event => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          const distanceToOlder = contentSize.height - contentOffset.y - layoutMeasurement.height;
          if (distanceToOlder < 72 && browseOlder.current && history?.olderCursor && !loading && !loadingOlder && !readError) {
            browseOlder.current = false;
            loadOlder();
          }
        }}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled" contentContainerStyle={chatStyles.history}
        ListFooterComponent={<>
          {loadingOlder && <ActivityIndicator accessibilityLabel="Đang tải tin cũ" color={colors.accent} />}
          {verificationError && <Text accessibilityRole="alert" style={styles.error}>
            Chưa tải được nội dung xác minh. Vuốt xuống để thử lại.
          </Text>}
          {!history?.olderCursor && verification?.pairs.map(pair => <View key={pair.questionId} style={chatStyles.pair}>
            <View style={[chatStyles.bubble, verification.viewerRole === 'postAuthor' ? chatStyles.own : chatStyles.other]}>
              <Text style={styles.heading}>Câu hỏi xác minh</Text><Text style={styles.body}>{pair.questionText}</Text>
            </View>
            <View style={[chatStyles.bubble, verification.viewerRole === 'claimant' ? chatStyles.own : chatStyles.other]}>
              <Text style={styles.heading}>Câu trả lời</Text><Text style={styles.body}>{pair.answerText}</Text>
            </View>
          </View>)}
          {history?.messages.length === 0 && <Text style={styles.muted}>Chưa có tin nhắn trao đổi.</Text>}
        </>}
        renderItem={({ item: message, index }) => {
          const own = message.senderId === session.accountId;
          const day = new Date(message.sentAt).toDateString();
          const previous = messages[index + 1];
          const beginsDay = !previous || day !== new Date(previous.sentAt).toDateString();
          const dayLabel = day === new Date().toDateString() ? 'Hôm nay' : conversationDate(message.sentAt);
          const time = new Date(message.sentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
          return <View>
            {beginsDay && <Text style={chatStyles.stamp}>{dayLabel} · {time}</Text>}
            <View style={[chatStyles.bubble, own ? chatStyles.outgoing : chatStyles.other]}>
              <Text style={[chatStyles.message, own && chatStyles.outgoingText]} selectable
                accessibilityLabel={`${own ? 'Bạn' : 'Đối tác'} · ${displayTime(message.sentAt)} · ${message.text}`}>
                {message.text}
              </Text>
            </View>
          </View>;
        }} />
      {(writable || !!writeNotice) && <View style={chatStyles.composer}>
        {!!writeNotice && <Text accessibilityRole="alert" style={styles.error}>{writeNotice}</Text>}
        {writable && uncertainAfter !== undefined && <Button title="Soạn tin mới"
          disabled={lastRead <= uncertainAfter} onPress={startNewMessage} />}
        {writable && uncertainAfter === undefined && <>
          {tooLong && <Text accessibilityRole="alert" style={styles.error}>Tin nhắn tối đa 2.000 ký tự.</Text>}
          <View style={chatStyles.composerRow}>
            <TextInput multiline style={chatStyles.input} editable={!request.pending}
              accessibilityLabel="Tin nhắn" placeholder="Nhập tin nhắn" placeholderTextColor={colors.muted}
              value={draft} onChangeText={setDraft} />
            <Pressable accessibilityRole="button" accessibilityLabel={request.pending ? 'Đang gửi tin nhắn' : 'Gửi tin nhắn'}
              accessibilityState={{ disabled: sendDisabled, busy: request.pending }} disabled={sendDisabled}
              onPress={send} style={({ pressed }) => [chatStyles.send, sendDisabled && chatStyles.sendDisabled, pressed && chatStyles.sendPressed]}>
              {request.pending ? <ActivityIndicator size="small" color={colors.accent} />
                : <Icon name="send" color={sendDisabled ? colors.muted : colors.surface} />}
            </Pressable>
          </View>
        </>}
      </View>}
    </KeyboardAvoidingView>
  </Screen>;
}

const chatStyles = StyleSheet.create({
  body: { flex: 1 },
  history: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  readNotice: { padding: 16, color: colors.error },
  readOnly: { paddingHorizontal: 16, paddingVertical: 7, color: colors.muted, backgroundColor: colors.soft },
  pair: { gap: 8, marginBottom: 8 },
  stamp: { textAlign: 'center', color: colors.muted, fontSize: 12, fontWeight: '600', marginVertical: 10 },
  message: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  bubble: { maxWidth: '80%', borderRadius: 17, paddingHorizontal: 13, paddingVertical: 8 },
  outgoing: { alignSelf: 'flex-end', backgroundColor: colors.accent, borderBottomRightRadius: 5 },
  outgoingText: { color: colors.surface },
  own: { alignSelf: 'flex-end', backgroundColor: colors.soft, borderBottomRightRadius: 5 },
  other: { alignSelf: 'flex-start', backgroundColor: colors.soft, borderBottomLeftRadius: 5 },
  composer: { paddingHorizontal: 13, paddingVertical: 9, gap: 6, backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 48, maxHeight: 132, borderRadius: 22, color: colors.ink,
    backgroundColor: colors.soft, paddingHorizontal: 15, paddingVertical: 10, fontSize: 15, lineHeight: 21, textAlignVertical: 'center' },
  send: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24,
    backgroundColor: colors.accent },
  sendDisabled: { backgroundColor: colors.soft },
  sendPressed: { opacity: 0.72 },
});
