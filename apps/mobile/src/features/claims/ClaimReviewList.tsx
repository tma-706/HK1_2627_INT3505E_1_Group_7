import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { colors, Header, Icon, Screen } from '../../shared/ui/MobileUI';
import { ClaimChatError, listPostClaims, type ClaimSummary } from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { claimStatusLabel, claimListStyles, deniedStatus, displayTime, requestError, styles, useHardwareBack } from './ClaimChatUI';
import { withRequestTimeout } from './request-timeout';
import type { ClaimSelection } from './ClaimDetail';

export default function ClaimReviewList({ token, postId, select, onBack }: {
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
        const status = claimStatusLabel[item.status];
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
