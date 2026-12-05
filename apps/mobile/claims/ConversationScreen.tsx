import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../MobileUI';
import {
  ClaimChatError, getConversation, listMessages, sendMessage, type Conversation, type Message,
} from '../claim-chat-api';
import { gatewayReadTimeoutMs, type LocalSession } from '../identity-api';
import { displayTime, ReadStatus, requestError, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';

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

export default function ConversationScreen({ conversationId, session, onBack }: {
  conversationId: string; session: LocalSession; onBack: () => void;
}) {
  useHardwareBack(onBack);
  const token = session.accessToken;
  const [history, setHistory] = useState<History>();
  const [readError, setReadError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [writeNotice, setWriteNotice] = useState('');
  const [uncertainAfter, setUncertainAfter] = useState<number>();
  const [lastRead, setLastRead] = useState(0);
  const readVersion = useRef(0);
  const readRequest = useRef<AbortController | null>(null);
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
      return { page, conversation: await getConversation(token, conversationId, signal) };
    }).then(({ page, conversation }) => {
      if (readRequest.current !== controller) return;
      setReadError(undefined);
      if (conversation) {
        setHistory(previous => latestHistory(previous, conversation, page));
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
      if (error instanceof ClaimChatError && [401, 403, 404].includes(error.status)) setHistory(undefined);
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
      if (AppState.currentState === 'active') read(null, true);
    }, refreshMs);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') read(null, true);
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

  return <Screen>
    <Header title="Trò chuyện" onBack={onBack}
      action={<Button title="Làm mới" tone="plain" disabled={loading || loadingOlder} onPress={() => read()} />} />
    <FlatList data={history?.messages ?? []} keyExtractor={message => message.messageId}
      keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
      ListHeaderComponent={<>
        <ReadStatus loading={loading} error={readError} refresh={() => read()}
          fallback="Chưa tải được tin nhắn." />
        {history?.conversation.mode === 'readOnly' && <Text style={styles.muted}>Hội thoại chỉ đọc.</Text>}
        {history?.messages.length === 0 && <Text style={styles.muted}>Chưa có tin nhắn.</Text>}
      </>}
      renderItem={({ item }) => {
        const own = item.senderId === session.accountId;
        return <View style={[styles.card, chatStyles.message, own ? chatStyles.own : chatStyles.other]}>
          <Text style={styles.muted}>{own ? 'Bạn' : 'Đối tác'} · {displayTime(item.sentAt)}</Text>
          <Text style={styles.body} selectable>{item.text}</Text>
        </View>;
      }}
      ListFooterComponent={history?.olderCursor ? <Button
        title={loadingOlder ? 'Đang tải…' : 'Xem tin nhắn cũ hơn'} disabled={loadingOlder || loading}
        onPress={() => read(history.olderCursor)} /> : undefined} />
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

const chatStyles = StyleSheet.create({
  composer: { paddingHorizontal: 18, paddingBottom: 12, gap: 8 },
  message: { maxWidth: '90%' },
  own: { alignSelf: 'flex-end', backgroundColor: colors.soft },
  other: { alignSelf: 'flex-start' },
});
