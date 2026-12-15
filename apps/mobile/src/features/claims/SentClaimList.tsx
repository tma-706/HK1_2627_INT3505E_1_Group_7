import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Icon, Screen } from '../../shared/ui/MobileUI';
import { ClaimChatError, listMyClaims, type ClaimSummary } from './claim-chat-api';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { claimListStyles, deniedStatus, requestError, styles, useHardwareBack } from './ClaimChatUI';
import { withRequestTimeout } from './request-timeout';
import type { ClaimSelection } from './ClaimDetail';
import ClaimSummaryCard from './ClaimSummaryCard';

export default function SentClaimList({ active, token, sourcePostId, select, onBack, onLogin }: {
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
    <ClaimSummaryCard item={item} token={token} fallback={fallback} />
    <Icon name="next" color={colors.muted} size={18} />
  </Pressable>;
}

const sentClaimStyles = StyleSheet.create({
  list: { flexGrow: 1, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
    backgroundColor: colors.surface, borderRadius: 17, borderWidth: 1, borderColor: colors.border },
});
