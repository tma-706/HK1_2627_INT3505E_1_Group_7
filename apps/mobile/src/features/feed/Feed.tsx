import { gatewayFetch, gatewayOrigin, gatewayReadTimeoutMs } from '../../api/gateway';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Icon, Screen } from '../../shared/MobileUI';
import { loadPublicPosts, PublicFeedError, type PublicPost, type PublicPostPage } from '@lost-found/public-feed';
import FoundPostCard, { mergePosts } from './FoundPostCard';

export type FeedActions = {
  openRegistration?: () => void;
  openLogin: () => void;
  openSearch: () => void;
  openPost: (postId: string) => void;
  openAdmin?: () => void;
  openProfile?: () => void;
  openPostMenu?: () => void;
  openMyClaims?: () => void;
  openInbox?: () => void;
  signedIn: boolean;
  pending: boolean;
  message?: string;
};

type Mode = 'initial' | 'more' | 'refresh';
type FeedState = {
  page?: PublicPostPage;
  busy?: Mode;
  initialError?: boolean;
  refreshError?: boolean;
  moreError?: 'retry' | 'cursor';
};
type Request = {
  mode: Mode;
  controller: AbortController;
  deadline?: ReturnType<typeof setTimeout>;
};

function Notice({ message, label, onPress }: { message: string; label: string; onPress: () => void }) {
  return <View style={styles.notice}>
    <Text accessibilityRole="alert" style={styles.body}>{message}</Text>
    <Button title={label} onPress={onPress} />
  </View>;
}

function Loading({ label }: { label: string }) {
  return <View accessibilityLiveRegion="polite" style={styles.loading}>
    <ActivityIndicator color={colors.accent} />
    <Text style={styles.body}>{label}</Text>
  </View>;
}

function Tab({ label, icon, selected, onPress, disabled }: {
  label: string; icon: 'feed' | 'post' | 'profile' | 'chat';
  selected?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
    disabled={disabled} onPress={onPress} style={styles.tab}>
    <View style={[styles.tabIcon, selected && styles.selectedTab]}>
      <Icon name={icon} color={selected ? colors.accent : colors.muted} size={21} />
    </View>
    <Text style={[styles.tabLabel, selected && styles.selectedLabel]}>{label}</Text>
  </Pressable>;
}

export default function Feed({
  openRegistration, openLogin, openSearch, openPost, openAdmin, openProfile, openPostMenu, openMyClaims, openInbox,
  signedIn, pending, message,
}: FeedActions) {
  const [state, setState] = useState<FeedState>({ busy: 'initial' });
  const currentState = useRef(state);
  const active = useRef<Request | null>(null);
  const list = useRef<FlatList<PublicPost>>(null);

  const update = useCallback((next: FeedState) => {
    currentState.current = next;
    setState(next);
  }, []);

  const cancel = useCallback(() => {
    const request = active.current;
    active.current = null;
    if (request) {
      clearTimeout(request.deadline);
      request.controller.abort();
    }
  }, []);

  const load = useCallback((mode: Mode, retryMore = false) => {
    const previous = currentState.current;
    const cursor = previous.page?.nextCursor;
    if (mode === 'more') {
      if (!cursor || active.current || (previous.moreError && !retryMore)) return;
    } else if (active.current && active.current.mode !== 'more') {
      return;
    }

    cancel();
    const request: Request = { mode, controller: new AbortController() };
    active.current = request;
    update({ ...previous, busy: mode, initialError: false, refreshError: false });
    const settle = (result: FeedState) => {
      if (active.current !== request) return;
      clearTimeout(request.deadline);
      active.current = null;
      update(result);
    };
    const fail = (error?: unknown) => {
      if (mode === 'initial') settle({ initialError: true });
      if (mode === 'refresh') settle({ ...previous, busy: undefined, refreshError: true });
      if (mode === 'more' && previous.page) {
        const cursorRejected = error instanceof PublicFeedError && error.status === 400;
        settle({
          ...previous,
          busy: undefined,
          page: cursorRejected ? { ...previous.page, nextCursor: null } : previous.page,
          moreError: cursorRejected ? 'cursor' : 'retry',
        });
      }
    };
    request.deadline = setTimeout(() => {
      fail();
      request.controller.abort();
    }, gatewayReadTimeoutMs);
    void loadPublicPosts(gatewayOrigin, request.controller.signal, mode === 'more' ? cursor ?? undefined : undefined, {}, gatewayFetch)
      .then(page => settle({
        page: { items: mergePosts(mode === 'more' ? previous.page?.items ?? [] : [], page.items), nextCursor: page.nextCursor },
      }), fail);
  }, [cancel, update]);

  useLayoutEffect(() => {
    load('initial');
    return cancel;
  }, [cancel, load]);

  function refresh() {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    load(currentState.current.page ? 'refresh' : 'initial');
  }

  const { page, busy, initialError, refreshError, moreError } = state;
  return (
    <Screen>
      <View style={styles.header}>
        <View style={[styles.headerRow, !signedIn && styles.guestHeaderRow]}>
          <View style={[styles.wordmark, !signedIn && styles.guestWordmark]}>
            <View style={styles.brandMark}><Icon name="item" color={colors.paper} size={22} /></View>
            <Text style={[styles.brand, !signedIn && styles.guestBrand]}>Lost &amp; Found</Text>
          </View>
          <View style={[styles.headerActions, !signedIn && styles.guestActions]}>
            {signedIn ? openAdmin && <Button title="Quản trị" tone="plain" onPress={openAdmin} disabled={pending} /> : <>
              {openRegistration && <Button title="Đăng ký" tone="plain" compact onPress={openRegistration} />}
              <Button title="Đăng nhập" compact onPress={openLogin} />
            </>}
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Tìm bài đăng" onPress={openSearch}
          style={({ pressed }) => [styles.search, pressed && styles.searchPressed]}>
          <View style={styles.searchIcon}><Icon name="search" color={colors.paper} /></View>
          <Text style={styles.searchTitle}>Tìm đồ thất lạc</Text>
          <Icon name="next" color={colors.paper} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>Bảng tin</Text>
        {openMyClaims && <Button title="Yêu cầu của tôi" tone="plain" onPress={openMyClaims} />}
        {message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
      </View>
      {busy === 'refresh' && <Loading label="Đang cập nhật" />}
      {refreshError && <Notice message="Chưa cập nhật được bảng tin." label="Thử lại" onPress={refresh} />}
      <FlatList
        ref={list}
        data={page?.items ?? []}
        keyExtractor={post => post.postId}
        contentContainerStyle={styles.list}
        alwaysBounceVertical
        refreshing={busy === 'refresh'}
        onRefresh={refresh}
        onEndReached={() => load('more')}
        onEndReachedThreshold={0.35}
        ListEmptyComponent={page ? <Text style={styles.empty}>Chưa có bài nhặt nào.</Text> :
          initialError ? <Notice message="Chưa tải được bảng tin." label="Thử lại" onPress={refresh} /> :
            <Loading label="Đang tải bảng tin" />}
        ListFooterComponent={busy === 'more' ? <Loading label="Đang tải thêm" /> :
          moreError === 'cursor' ? <Notice message="Phiên tải thêm đã hết hiệu lực." label="Tải lại bảng tin" onPress={refresh} /> :
            moreError === 'retry' ? <Notice message="Chưa tải thêm được bài." label="Thử tải thêm" onPress={() => load('more', true)} /> :
              page?.items.length && page.nextCursor === null ? <Text style={styles.empty}>Bạn đã xem hết bài.</Text> : undefined}
        renderItem={({ item }) => <FoundPostCard post={item} onPress={() => openPost(item.postId)} />}
      />
      <View style={styles.tabs} accessibilityRole="tablist">
        <Tab label="Bảng tin" icon="feed" selected onPress={refresh} />
        {<Tab label="Đăng bài" icon="post" onPress={openPostMenu ?? openLogin} disabled={pending} />}
        <Tab label="Tin nhắn" icon="chat" onPress={openInbox ?? openLogin} disabled={pending} />
        <Tab label="Hồ sơ" icon="profile" onPress={openProfile ?? openLogin} disabled={pending} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 18, paddingTop: 7, gap: 13 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, minHeight: 46 },
  guestHeaderRow: { flexWrap: 'nowrap', gap: 6 },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  guestWordmark: { flex: 1, gap: 6 },
  brandMark: { backgroundColor: colors.accent, width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  guestActions: { flexWrap: 'nowrap', flexShrink: 1 },
  brand: { color: colors.ink, fontSize: 19, fontWeight: '800', letterSpacing: -0.65 },
  guestBrand: { flexShrink: 1, fontSize: 17 },
  search: { backgroundColor: colors.dark, minHeight: 66, borderRadius: 21, padding: 11, gap: 12,
    flexDirection: 'row', alignItems: 'center' },
  searchPressed: { opacity: 0.82 },
  searchIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#5B3B56' },
  searchTitle: { flex: 1, color: colors.surface, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  heading: { fontSize: 29, fontWeight: '800', color: colors.ink, letterSpacing: -0.9, marginTop: 2 },
  list: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 18, gap: 10 },
  body: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, backgroundColor: colors.surface, borderRadius: 16, gap: 5 },
  loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 12, gap: 8 },
  empty: { textAlign: 'center', color: colors.muted, padding: 18 },
  tabs: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1,
    borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 6 },
  tab: { flex: 1, minHeight: 50, gap: 3, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 2 },
  tabIcon: { width: 47, height: 31, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  selectedTab: { backgroundColor: colors.soft },
  tabLabel: { color: colors.muted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  selectedLabel: { color: colors.accent, fontWeight: '800' },
});
