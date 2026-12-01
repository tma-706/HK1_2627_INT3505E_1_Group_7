import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StatusBar, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { loadPublicPosts, PublicFeedError, type PublicPost, type PublicPostPage } from '@lost-found/public-feed';
import { foundTimeLabel, publicAreaLabel } from './feed-post';
import type { FeedActions } from './RegistrationFlow';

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

function mergePosts(existing: PublicPost[], incoming: PublicPost[]) {
  const seen = new Set(existing.map(post => post.postId));
  const items = existing.slice();
  for (const post of incoming) {
    if (seen.has(post.postId)) continue;
    seen.add(post.postId);
    items.push(post);
  }
  return items;
}

function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.action}>
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

function Notice({ message, label, onPress }: { message: string; label: string; onPress: () => void }) {
  return <View style={styles.notice}>
    <Text accessibilityRole="alert" style={styles.body}>{message}</Text>
    <Action label={label} onPress={onPress} />
  </View>;
}

function Loading({ label }: { label: string }) {
  return <View accessibilityLiveRegion="polite" style={styles.loading}>
    <ActivityIndicator color="#1E4BDD" />
    <Text style={styles.body}>{label}</Text>
  </View>;
}

const tabIcons = {
  feed: require('./assets/feed/feed.png'),
  post: require('./assets/feed/post.png'),
  notifications: require('./assets/feed/bell.png'),
  profile: require('./assets/feed/profile.png'),
} satisfies Record<string, ImageSourcePropType>;

function Tab({ label, icon, selected, onPress, disabled }: {
  label: string; icon: keyof typeof tabIcons; selected?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
    disabled={disabled} onPress={onPress} style={[styles.tab, selected && styles.selectedTab]}>
    <Image accessible={false} source={tabIcons[icon]} style={[styles.tabIcon, selected && styles.selectedIcon]} />
    <Text style={[styles.tabLabel, selected && styles.selectedLabel]}>{label}</Text>
  </Pressable>;
}

export default function Feed({
  openRegistration, openLogin, openPost, openAdmin, openProfile, openFoundPost, logout, pending, message,
}: FeedActions) {
  const [state, setState] = useState<FeedState>({ busy: 'initial' });
  const [notificationsUnavailable, setNotificationsUnavailable] = useState(false);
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
    }, 12_000);
    void loadPublicPosts(process.env.EXPO_PUBLIC_GATEWAY_URL, request.controller.signal, mode === 'more' ? cursor ?? undefined : undefined)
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
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.brand}>Lost &amp; Found</Text>
          <View style={styles.headerActions}>
            {logout ? <>
              {openAdmin && <Action label="Quản trị" onPress={openAdmin} disabled={pending} />}
              <Action label="Đăng xuất" onPress={logout} disabled={pending} />
            </> : <>
              <Action label="Đăng ký" onPress={openRegistration} />
              <Action label="Đăng nhập" onPress={openLogin} />
            </>}
          </View>
        </View>
        <Text accessibilityRole="header" style={styles.heading}>Bảng tin</Text>
        {message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
        {notificationsUnavailable && logout && <Text accessibilityRole="alert" style={styles.body}>Thông báo chưa khả dụng.</Text>}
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
        renderItem={({ item }) => {
          const photo = item.photos[0];
          return (
            <Pressable accessibilityRole="button" style={styles.card} onPress={() => openPost(item.postId)}>
              {photo?.url.startsWith('https://') && <Image source={{ uri: photo.url }} style={styles.photo}
                accessibilityLabel={photo.altText ?? 'Ảnh đồ nhặt'} />}
              <View style={styles.cardBody}>
                <Text style={styles.title}>{item.title}</Text>
                <View style={styles.facts}>
                  <Text style={styles.body}>{publicAreaLabel(item.areaId)}</Text>
                  <Text style={styles.body}>{foundTimeLabel(item.occurredAt)}</Text>
                </View>
              </View>
            </Pressable>
          );
        }}
      />
      <View style={styles.tabs} accessibilityRole="tablist">
        <Tab label="Bảng tin" icon="feed" selected onPress={refresh} />
        <Tab label="Đăng bài" icon="post" onPress={openFoundPost ?? openLogin} disabled={pending} />
        <Tab label="Thông báo" icon="notifications" onPress={logout ? () => setNotificationsUnavailable(true) : openLogin} disabled={pending} />
        <Tab label="Hồ sơ" icon="profile" onPress={openProfile ?? openLogin} disabled={pending} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F3F6FA' },
  header: { backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderColor: '#D5E0F0' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap' },
  brand: { color: '#263E71', fontSize: 15, fontWeight: '700' },
  heading: { fontSize: 26, fontWeight: '800', color: '#10192C' },
  action: { paddingHorizontal: 8, minWidth: 48, minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  actionLabel: { color: '#1E4BDD', fontWeight: '700' },
  list: { flexGrow: 1, padding: 12, gap: 10 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5E0F0', borderRadius: 15, overflow: 'hidden' },
  photo: { width: '100%', aspectRatio: 2, backgroundColor: '#E5EBF3' },
  cardBody: { padding: 12, gap: 5 },
  title: { color: '#10192C', fontSize: 17, fontWeight: '800' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  body: { color: '#405675', fontSize: 14 },
  notice: { padding: 12, backgroundColor: '#FFFFFF', gap: 4 },
  loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 12, gap: 8 },
  empty: { textAlign: 'center', color: '#405675', padding: 18 },
  tabs: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderColor: '#D5E0F0', padding: 4 },
  tab: { flex: 1, minHeight: 52, gap: 2, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 3, borderRadius: 12 },
  tabIcon: { width: 20, height: 20, tintColor: '#405675' },
  selectedIcon: { tintColor: '#1E4BDD' },
  tabLabel: { color: '#405675', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  selectedTab: { backgroundColor: '#EEF3FF' },
  selectedLabel: { color: '#1E4BDD' },
});
