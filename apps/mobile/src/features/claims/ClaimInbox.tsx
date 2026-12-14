import { CountBadge } from '../../shared/ui/MainTabs';
import { countUnreadNotifications } from './notification-read-state';
import type { UnreadMessages } from './message-read-state';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, FlatList, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { Button, colors, Icon, Screen } from '../../shared/ui/MobileUI';
import {
  cancelConversationMatch, ClaimChatError, getMessagePreview, listConversations, type Conversation,
} from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { conversationDate, requestError, styles, useHardwareBack, useWrite, withRequestTimeout } from './ClaimChatUI';
import {
  ConversationHeader, ConversationIconButton, ConversationPhoto, MatchConfirmation, conversationColors,
} from './ConversationDesign';
import { useConversationItem } from './ConversationItem';

export default function ClaimInbox({ token, onBack, open, openNotifications, tabs, onOpenMyClaims, accountId, unreadMessages }: {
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
    {onOpenMyClaims && <View style={inboxStyles.claimShortcut}>
      <Button title="Yêu cầu của tôi" onPress={onOpenMyClaims} />
    </View>}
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
  claimShortcut: { paddingHorizontal: 11 },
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
