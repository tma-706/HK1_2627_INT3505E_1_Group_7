import { ReturnChatCard, ReturnChatDialog, type ReturnDialog } from './ReturnChatCard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/MobileUI';
import {
  ClaimChatError, cancelReturn, confirmReturn, reportReturn, getConversation, getConversationVerification, listMessages, sendMessage, type Conversation, type Message, type ReturnRequest,
} from './claim-chat-api';
import { type LocalSession } from '../auth/identity-api';
import { gatewayReadTimeoutMs } from '../../api/gateway';
import { conversationDate, displayTime, messageTime, requestError, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';

import { ItemThumbnail, usePostIdentity } from '../posts/PostIdentity';

const refreshMs = 4_000;
const maximumMessageLength = 2_000;

type History = { conversation: Conversation; messages: Message[]; olderCursor: string | null };

function latestHistory(history: History | undefined, conversation: Conversation, page: {
  items: Message[]; nextCursor: string | null;
}) {
  const ids = new Set(page.items.map(message => message.messageId));
  if (!history || !history.messages.some(message => ids.has(message.messageId))) {
    return { conversation, messages: page.items, olderCursor: page.nextCursor };
  }
  // A concurrent send may have returned before a refresh that started earlier.
  const merged = [...page.items, ...history.messages.filter(message => !ids.has(message.messageId))];
  merged.sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.messageId.localeCompare(a.messageId));
  return { conversation, messages: merged, olderCursor: history.olderCursor };
}

export default function ConversationScreen({ conversationId, session, onBack, onLogin }: {
  conversationId: string; session: LocalSession; onBack: () => void; onLogin: () => void;
}) {
  const [dialog, setDialog] = useState<ReturnDialog>();
  const [compare, setCompare] = useState(false);
  const [returnNotice, setReturnNotice] = useState('');
  const [returnUncertain, setReturnUncertain] = useState<number>();
  const [reportNote, setReportNote] = useState('');
  const [receipt, setReceipt] = useState<ReturnRequest['myDisputeReceipt']>();
  useHardwareBack(onBack);
  const token = session.accessToken;
  const login = useRef(onLogin);
  login.current = onLogin;
  const [history, setHistory] = useState<History>();
  const [readError, setReadError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [writeNotice, setWriteNotice] = useState('');
  const [uncertainAfter, setUncertainAfter] = useState<number>();
  const [lastRead, setLastRead] = useState(0);
  const list = useRef<FlatList<Message>>(null);
  const scrolled = useRef(false);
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
        setDialog(undefined);
        if (status === 401) login.current();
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

  const conversation = history?.conversation;
  const handover = conversation?.returnRequest;
  const item = usePostIdentity(conversation?.postId, token);
  const itemName = item?.title ?? conversation?.postTitle ?? 'món đồ';
  const itemKind = conversation?.interactionType === 'finderResponse' ? 'phản hồi' : 'yêu cầu';
  const messages = history?.messages ?? [];
  const sendDisabled = request.pending || !text || tooLong;
  const returnDisabled = request.pending || !!readError || (returnUncertain !== undefined && lastRead <= returnUncertain);
  const dialogAvailable = dialog === 'report' || (dialog === 'cancel' ? handover?.canCancel : handover?.canConfirm);

  useEffect(() => {
    if (dialog && !dialogAvailable && !request.pending) setDialog(undefined);
  }, [dialog, dialogAvailable, request.pending]);

  function openDialog(next: ReturnDialog) {
    setCompare(false);
    setReportNote('');
    setReturnNotice('');
    setDialog(next);
  }

  function replaceReturn(value: ReturnRequest) {
    setHistory(previous => previous && ({
      ...previous, conversation: { ...previous.conversation, returnRequest: value,
        mode: value.status === 'pending' ? previous.conversation.mode : 'readOnly' },
    }));
  }

  function reload() {
    readRequest.current?.abort();
    readRequest.current = null;
    setLoadingOlder(false);
    read();
  }

  function submitReturn() {
    if (!handover || !dialog || !dialogAvailable || returnDisabled) return;
    const { postId, requestId } = handover;
    if (dialog === 'report') {
      request.write(signal => reportReturn(token, postId, requestId, reportNote, signal), result => {
        setReceipt(result);
        reload();
      }, error => {
        setDialog(undefined);
        setReturnNotice(requestError(error, 'Chưa xác nhận được kết quả báo cáo. Vuốt xuống để kiểm tra.'));
        reload();
      });
      return;
    }
    request.write(async signal => {
      try {
        const value = dialog === 'cancel' ? await cancelReturn(token, postId, requestId, signal)
          : await confirmReturn(token, postId, { requestId, expectedEffect: dialog }, signal);
        return { value, changed: false };
      } catch (error) {
        if (!(error instanceof ClaimChatError) || error.status !== 409) throw error;
        const current = await getConversation(token, conversationId, signal);
        return { value: current.returnRequest, changed: true };
      }
    }, ({ value, changed }) => {
      if (value) replaceReturn(value);
      if (changed && dialog !== 'cancel' && value?.canConfirm) {
        setDialog(value.otherConfirmed ? 'complete' : 'invite');
        setCompare(true);
      } else {
        setDialog(undefined);
      }
      reload();
    }, error => {
      setDialog(undefined);
      setReturnUncertain(readVersion.current);
      setReturnNotice(requestError(error, 'Chưa xác nhận được kết quả. Vuốt xuống để kiểm tra trước khi thử lại.'));
      if (error instanceof ClaimChatError && error.status === 401) onLogin();
      else if (error instanceof ClaimChatError && [403, 404].includes(error.status)) reload();
    });
  }

  return <Screen>
    <Header title={itemName} onBack={onBack} bordered
      leading={<ItemThumbnail url={item?.photoUrl} size={40} />}
      action={handover && !readError && <Button title="Báo cáo" compact disabled={request.pending}
        onPress={() => openDialog('report')} />} />
    <KeyboardAvoidingView style={chatStyles.body} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {history?.conversation.mode === 'readOnly' && <Text style={chatStyles.readOnly}>Hội thoại chỉ đọc.</Text>}
      {readError && <Text accessibilityRole="alert" style={chatStyles.readNotice}>
        {requestError(readError, 'Chưa tải được tin nhắn. Vuốt xuống để thử lại.')}
      </Text>}
      <FlatList ref={list} inverted data={messages} keyExtractor={message => message.messageId}
        refreshing={loading} onRefresh={() => read(retryPage.current)}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScrollBeginDrag={() => { scrolled.current = true; }}
        onEndReachedThreshold={0.25}
        onEndReached={() => {
          if (scrolled.current && history?.olderCursor && !readError && !loading) read(history.olderCursor);
        }}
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
          const older = messages[index + 1];
          const date = new Date(message.sentAt).toDateString();
          const dayStart = !older || date !== new Date(older.sentAt).toDateString();
          const dayLabel = date === new Date().toDateString() ? 'Hôm nay' : conversationDate(message.sentAt);
          return <View>
            {dayStart && <Text style={chatStyles.stamp}>{dayLabel} · {messageTime(message.sentAt)}</Text>}
            <View style={[chatStyles.bubble, own ? chatStyles.outgoing : chatStyles.other]}>
              <Text style={[chatStyles.message, own && chatStyles.outgoingText]} selectable
                accessibilityLabel={`${own ? 'Bạn' : 'Đối tác'} · ${displayTime(message.sentAt)} · ${message.text}`}>
                {message.text}
              </Text>
            </View>
          </View>;
        }} />
      {!!returnNotice && <Text accessibilityRole="alert" style={chatStyles.readNotice}>{returnNotice}</Text>}
      {handover && !readError && <ReturnChatCard value={handover} itemKind={itemKind}
        confirmationNeeded={!!conversation?.needsReturnConfirmation} disabled={returnDisabled} open={openDialog} />}
      {(writable || !!writeNotice) && <View style={chatStyles.composer}>
        {!!writeNotice && <Text accessibilityRole="alert" style={styles.error}>{writeNotice}</Text>}
        {writable && uncertainAfter !== undefined && <Button title="Soạn tin mới"
          disabled={lastRead <= uncertainAfter} onPress={startNewMessage} />}
        {writable && uncertainAfter === undefined && <>
          {tooLong && <Text accessibilityRole="alert" style={styles.error}>Tin nhắn tối đa 2.000 ký tự.</Text>}
          <View style={chatStyles.composerRow}>
            <TextInput multiline style={chatStyles.input} editable={!request.pending}
              accessibilityLabel="Nhập tin nhắn" placeholder="Nhập tin nhắn" placeholderTextColor={colors.muted}
              value={draft} onChangeText={setDraft} />
            <Pressable accessibilityRole="button" accessibilityLabel={request.pending ? 'Đang gửi tin nhắn' : 'Gửi tin nhắn'}
              accessibilityState={{ disabled: sendDisabled, busy: request.pending }}
              disabled={sendDisabled} onPress={send} style={[chatStyles.send, sendDisabled && chatStyles.sendDisabled]}>
              {request.pending ? <ActivityIndicator size="small" color={colors.accent} />
                : <Icon name="send" color={sendDisabled ? colors.muted : colors.surface} />}
            </Pressable>
          </View>
        </>}
      </View>}
    </KeyboardAvoidingView>
    {dialog && dialogAvailable && handover && !readError && <ReturnChatDialog dialog={dialog} value={handover}
      itemName={itemName} itemKind={itemKind} busy={request.pending} compare={compare}
      receipt={receipt ?? handover.myDisputeReceipt} note={reportNote} setNote={setReportNote}
      dismiss={() => setDialog(undefined)} submit={submitReturn} />}
  </Screen>;
}

const chatStyles = StyleSheet.create({
  body: { flex: 1 },
  history: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  readOnly: { paddingHorizontal: 16, paddingVertical: 7, color: colors.muted, backgroundColor: colors.soft },
  readNotice: { padding: 16, color: colors.error },
  pair: { gap: 8, marginBottom: 8 },
  stamp: { textAlign: 'center', color: colors.muted, fontSize: 12, fontWeight: '600',
    marginTop: 10, marginBottom: 12 },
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
    backgroundColor: colors.soft, paddingHorizontal: 15, paddingVertical: 10, fontSize: 15, lineHeight: 21 },
  send: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24,
    backgroundColor: colors.accent },
  sendDisabled: { backgroundColor: colors.soft },
});
