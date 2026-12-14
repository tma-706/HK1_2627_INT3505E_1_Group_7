import { markConversationRead } from './message-read-state';
import PostReturnScreen from '../returns/PostReturnScreen';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Icon, Screen } from '../../shared/ui/MobileUI';
import {
  cancelConversationMatch, ClaimChatError, confirmHandoverStep, getConversation, getConversationVerification, listMessages, sendMessage, type HandoverStep, type Message,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { conversationDate, displayTime, requestError, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';
import { latestHistory, type History } from './conversation-history';
import { useConversationItem } from './ConversationItem';
import { AgreeToReturnSheet, ConversationHandover } from './ConversationHandover';

import {
  ConversationHeader, ConversationIconButton, ConversationPopover, HandoverDeclineConfirmation,
  HandoverIcon, HandoverOption, conversationColors,
} from './ConversationDesign';

const refreshMs = 4_000;
const maximumMessageLength = 2_000;

export default function ConversationScreen({ conversationId, session, onBack }: {
  conversationId: string; session: LocalSession; onBack: () => void;
}) {
  const [showReturn, setShowReturn] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelError, setCancelError] = useState<string>();
  const [agreeSheetOpen, setAgreeSheetOpen] = useState(false);
  const [handoverError, setHandoverError] = useState<string>();
  useHardwareBack(() => {
    if (showReturn) { setShowReturn(false); return; }
    if (panelOpen) { setPanelOpen(false); return; }
    onBack();
  });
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
        if (page.items[0] && AppState.currentState === 'active') markConversationRead(session.accountId, page.items[0]);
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
  }, [token, conversationId, session.accountId]);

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

  const conversation = history?.conversation;
  const returnActions = conversation?.returnActions;
  const handoverCompleted = Boolean(conversation?.handoverCompleted);
  const matchCancelled = conversation?.readOnlyReason === 'matchCancelled';
  useEffect(() => {
    if (handoverCompleted || matchCancelled) setConfirmCancel(false);
  }, [handoverCompleted, matchCancelled]);
  const text = draft.trim();
  const tooLong = Array.from(text).length > maximumMessageLength;
  const writable = conversation?.mode === 'readWrite' && !readError;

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

  function reloadAfterDecision() {
    readRequest.current?.abort();
    readRequest.current = null;
    setLoadingOlder(false);
    read();
  }

  function writeHandover(step: HandoverStep) {
    if (conversation?.handoverStage !== step || readError || request.pending) return;
    setHandoverError(undefined);
    request.write(signal => confirmHandoverStep(token, conversationId, step, signal), updatedConversation => {
      setAgreeSheetOpen(false);
      setHistory(previous => previous && { ...previous, conversation: updatedConversation });
      reloadAfterDecision();
    }, error => {
      setHandoverError(requestError(error, 'Chưa xác nhận được thao tác. Hãy thử lại.'));
      reloadAfterDecision();
    });
  }

  function onHandoverAction(step: HandoverStep) {
    Keyboard.dismiss();
    setHandoverError(undefined);
    if (step === 'agreeToReturn') setAgreeSheetOpen(true);
    else writeHandover(step);
  }

  function cancelMatch() {
    if (!canCancel || request.pending) return;
    setCancelError(undefined);
    request.write(signal => cancelConversationMatch(token, conversationId, signal), updatedConversation => {
      setHistory(previous => previous && { ...previous, conversation: updatedConversation });
      setDraft('');
      setConfirmCancel(false);
      setWriteNotice('');
      reloadAfterDecision();
    }, error => {
      setCancelError(requestError(error, 'Chưa xác nhận được việc huỷ. Hãy thử lại.'));
      reloadAfterDecision();
    });
  }

  function startNewMessage() {
    setWriteNotice('');
    setDraft('');
    setUncertainAfter(undefined);
  }

  const item = useConversationItem(history?.conversation.postId, token, history?.conversation.mode);
  const messages = history?.messages ?? [];
  const sendDisabled = request.pending || !text || tooLong;

  function loadOlder() {
    if (history?.olderCursor && !readError && !loading && !loadingOlder) read(history.olderCursor);
  }
  const awaitingHandoverAgreement = Boolean(conversation?.awaitingMyHandoverAgreement);
  const canCancel = Boolean(conversation?.canCancelMatch && !readError);
  const hasRequest = Boolean(returnActions?.activeReturnRequestId);
  const handoverStage = conversation?.handoverStage;
  const canViewReturn = !readError && (!handoverStage || handoverStage === 'receiptExpired')
    && (returnActions?.canStartReturn || hasRequest);
  const showAgreement = agreeSheetOpen && handoverStage === 'agreeToReturn' && !readError;
  useEffect(() => {
    if (handoverStage !== 'agreeToReturn') setAgreeSheetOpen(false);
    setHandoverError(undefined);
  }, [handoverStage]);
  const canOpenPanel = !handoverCompleted && (canViewReturn || canCancel);
  const showPanel = canOpenPanel && panelOpen;

  function showCancellation() {
    setPanelOpen(false);
    setCancelError(undefined);
    setConfirmCancel(true);
  }

  if (showReturn && history && returnActions) return <PostReturnScreen returnOnly key={conversationId} token={token}
    postId={history.conversation.postId} initialActions={returnActions}
    postType={history.conversation.interactionType === 'claim' ? 'found' : 'lost'}
    readActions={async signal => (await getConversation(token, conversationId, signal)).returnActions}
    onLogin={() => { setHistory(undefined); setShowReturn(false); onBack(); }}
    onBack={() => { setShowReturn(false); void read(); }} />;

  return <Screen style={chatStyles.screen}>
    <ConversationHeader title={item?.title ?? conversation?.postTitle ?? 'Món đồ'} photo={conversation && { uri: item?.photoUrl }} onBack={onBack}>
      {canOpenPanel && <ConversationIconButton
        label={!canViewReturn ? 'Thao tác hội thoại' : awaitingHandoverAgreement ? 'Trao trả. Bên kia đã đồng ý' : 'Trao trả'}
        disabled={request.pending} onPress={() => setPanelOpen(!showPanel)}>
        <HandoverIcon awaiting={awaitingHandoverAgreement} />
      </ConversationIconButton>}
      {handoverCompleted && <View style={chatStyles.finishedIcon}><HandoverIcon /></View>}
    </ConversationHeader>
    {showPanel && <ConversationPopover>
      {canViewReturn && <HandoverOption positive disabled={request.pending}
        label={awaitingHandoverAgreement ? 'Xác nhận trao trả' : hasRequest ? 'Chi tiết trao trả' : 'Trao trả đồ'}
        onPress={() => { setPanelOpen(false); setShowReturn(true); }} />}
      {canCancel && <HandoverOption label="Huỷ ghép cặp" disabled={request.pending} onPress={showCancellation} />}
    </ConversationPopover>}
    <HandoverDeclineConfirmation visible={confirmCancel} onClose={() => setConfirmCancel(false)}
      onConfirm={cancelMatch} pending={request.pending} disabled={!canCancel} error={cancelError ?? (confirmCancel && !canCancel
        ? 'Cặp này không còn khả dụng để huỷ.' : undefined)} />
    {handoverStage && !readError && <ConversationHandover stage={handoverStage} pending={request.pending}
      error={showAgreement ? undefined : handoverError} onAction={onHandoverAction} />}
    <AgreeToReturnSheet visible={showAgreement} pending={request.pending} error={handoverError}
      onClose={() => { setAgreeSheetOpen(false); setHandoverError(undefined); }}
      onConfirm={() => writeHandover('agreeToReturn')} />
    {handoverCompleted && <View accessibilityLiveRegion="polite" style={chatStyles.success}>
      <View style={chatStyles.successTitle}>
        <Text accessible={false} style={chatStyles.successCheck}>✓</Text>
        <Text accessibilityRole="header" style={chatStyles.panelTitle}>Trao trả thành công</Text>
      </View>
      <Text style={chatStyles.successCopy}>Bài đã ẩn khỏi bảng tin.</Text>
    </View>}
    <KeyboardAvoidingView style={chatStyles.body} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {readError && <Text accessibilityRole="alert" style={chatStyles.readNotice}>
        {requestError(readError, 'Chưa tải được tin nhắn. Vuốt xuống để thử lại.')}
      </Text>}
      {conversation?.mode === 'readOnly' && <Text style={chatStyles.readOnly}>{matchCancelled
        ? 'Đã hủy ghép cặp. Hội thoại chỉ đọc.' : 'Hội thoại chỉ đọc.'}</Text>}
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
                : <Icon name="send" color={colors.surface} />}
            </Pressable>
          </View>
        </>}
      </View>}
    </KeyboardAvoidingView>
  </Screen>;
}

const chatStyles = StyleSheet.create({
  screen: { backgroundColor: conversationColors.canvas },
  panelTitle: { color: conversationColors.ink, fontWeight: '800', fontSize: 20, textAlign: 'center' },
  finishedIcon: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  waiting: { color: conversationColors.muted, fontSize: 15, textAlign: 'center' },
  success: { marginHorizontal: 18, marginTop: 10, borderRadius: 18, padding: 15,
    backgroundColor: conversationColors.card, alignItems: 'center', gap: 5 },
  successTitle: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  successCheck: { color: conversationColors.wine, fontSize: 23, fontWeight: '800' },
  successCopy: { color: conversationColors.ink, fontSize: 15, textAlign: 'center' },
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
  composer: { paddingHorizontal: 13, paddingVertical: 9, gap: 6, backgroundColor: conversationColors.canvas },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 48, maxHeight: 132, borderRadius: 22, color: colors.ink,
    borderWidth: 1, borderColor: conversationColors.wine, backgroundColor: conversationColors.canvas,
    paddingHorizontal: 15, paddingVertical: 10, fontSize: 15, lineHeight: 21, textAlignVertical: 'center' },
  send: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24,
    backgroundColor: conversationColors.wine },
  sendDisabled: { backgroundColor: conversationColors.wine, opacity: 0.72 },
  sendPressed: { opacity: 0.72 },
});
