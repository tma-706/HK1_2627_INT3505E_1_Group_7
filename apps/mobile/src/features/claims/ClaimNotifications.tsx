import { isInboxNotification, isNotificationRead, markNotificationRead } from './notification-read-state';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Icon, Screen } from '../../shared/ui/MobileUI';
import { listNotifications, type Notification } from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { claimListStyles, deniedStatus, displayTime, requestError, styles, useHardwareBack } from './ClaimChatUI';
import { withRequestTimeout } from './request-timeout';
import { ConversationHeader, ConversationPhoto, conversationColors } from './ConversationDesign';
import { useConversationItem } from './ConversationItem';
import PostReturnScreen from '../returns/PostReturnScreen';
import type { ClaimSelection } from './ClaimDetail';

export default function ClaimNotifications({ token, accountId, tabs, onBack, onLogin, selectClaim, openSuggestions }: {
  token: string; accountId: string; tabs?: ReactNode; onBack: () => void; onLogin: () => void; selectClaim: (claim: ClaimSelection) => void;
  openSuggestions: (lostPostId: string) => void;
}) {
  const [target, setTarget] = useState<{ postId: string; requestId: string; response?: boolean }>();
  const [items, setItems] = useState<Notification[]>([]);
  const [photoRevision, setPhotoRevision] = useState(0);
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
        if (!after) setPhotoRevision(value => value + 1);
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
  return <Screen style={notificationStyles.screen}>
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
        const claim = item.event === 'newClaim' || item.event === 'claimDecision';
        const match = item.event === 'matchSuggestion';
        const unseen = !isNotificationRead(accountId, item);
        const title = match ? (item.suggestionTitle ? 'Có gợi ý mới' : 'Gợi ý từng được tìm thấy')
          : item.event === 'claimDecision' ? 'Đã có kết quả yêu cầu nhận đồ'
          : claim ? 'Yêu cầu mới cho bài nhặt'
          : item.reminderHours ? `Nhắc xác nhận sau ${item.reminderHours} giờ` : 'Nhắc xác nhận trao trả';
        const time = displayTime(item.createdAt, 'short');
        return <Pressable accessibilityRole="button" accessibilityLabel={[title, unseen && 'Chưa xem', time].filter(Boolean).join(', ')}
          onPress={() => {
            markNotificationRead(accountId, item);
            setItems(previous => previous.map(entry => entry.notificationId === item.notificationId ? { ...entry, read: true } : entry));
            if (claim) selectClaim({ postId, claimId: item.resourceId, review: item.event === 'newClaim' });
            else if (match) openSuggestions(postId);
            else setTarget({ postId, requestId: item.resourceId });
          }}
          style={({ pressed }) => [notificationStyles.row, unseen && notificationStyles.unseen, pressed && claimListStyles.pressed]}>
          {match ? <ConversationPhoto size={52} /> : <NotificationPhoto postId={postId} token={token} revision={photoRevision} />}
          <View style={notificationStyles.copy}>
            <View style={notificationStyles.titleLine}>
              {unseen && <View style={notificationStyles.dot} />}
              <Text style={[styles.heading, notificationStyles.title]}>{title}</Text>
            </View>
            {!!item.suggestionTitle && <Text style={styles.muted}>{item.suggestionTitle}</Text>}
            {!!item.postTitle && <Text style={styles.muted}>{item.postTitle}</Text>}
            <Text style={styles.muted}>{time}</Text>
          </View>
          <Icon name="next" color={colors.accent} size={18} />
        </Pressable>;
      }} />
    {tabs}
  </Screen>;
}

function NotificationPhoto({ postId, token, revision }: { postId: string; token: string; revision: number }) {
  const post = useConversationItem(postId, token, revision);
  return <ConversationPhoto uri={post?.photoUrl} size={52} />;
}

const notificationStyles = StyleSheet.create({
  screen: { backgroundColor: conversationColors.canvas },
  list: { flexGrow: 1, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: conversationColors.card,
    borderColor: colors.border, borderWidth: 1, borderRadius: 17 },
  copy: { flex: 1, gap: 5 },
  unseen: { backgroundColor: conversationColors.selected },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: conversationColors.accent },
});
