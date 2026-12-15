import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { loadFoundPostSearch } from './found-post-search-api';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, Keyboard, Pressable, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import {
  PublicFeedError, type FoundPostSearchQuery, type PublicPost, type PublicPostPage,
} from '@lost-found/public-feed';
import FoundPostCard, { mergePosts } from './FoundPostCard';
import SearchDateFilter, { dateQuery, type SearchFilters } from './SearchDateFilter';

type Result = { kind: 'loading' | 'error' } | {
  kind: 'page';
  page: PublicPostPage;
  more?: 'loading' | 'error' | 'cursor';
};

export default function FoundPostSearch({ token, feedRevision, visible, onBack, onOpenPost }: {
  token?: string;
  feedRevision: number;
  visible: boolean;
  onBack: () => void;
  onOpenPost: (postId: string) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [filters, setFilters] = useState<SearchFilters>({});
  const filterCount = Number(Boolean(filters.circle)) + Number(Boolean(filters.range));
  const [filterOpen, setFilterOpen] = useState(false);
  const [result, setResult] = useState<Result>({ kind: 'loading' });
  const applied = useRef<FoundPostSearchQuery>({});
  const list = useRef<FlatList<PublicPost>>(null);
  const pending = useRef<{ controller: AbortController; timer: ReturnType<typeof setTimeout> } | null>(null);

  const cancel = useCallback(() => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    clearTimeout(request.timer);
    request.controller.abort();
  }, []);

  const load = useCallback((previous?: PublicPostPage) => {
    cancel();
    const controller = new AbortController();
    const settle = (next: Result) => {
      const request = pending.current;
      if (request?.controller !== controller) return;
      pending.current = null;
      clearTimeout(request.timer);
      setResult(next);
    };
    const fail = (error?: unknown) => {
      const more = error instanceof PublicFeedError && error.status === 400 ? 'cursor' : 'error';
      settle(previous ? { kind: 'page', page: previous, more } : { kind: 'error' });
    };
    const timer = setTimeout(() => {
      fail();
      controller.abort();
    }, gatewayReadTimeoutMs);
    pending.current = { controller, timer };
    setResult(previous ? { kind: 'page', page: previous, more: 'loading' } : { kind: 'loading' });
    void loadFoundPostSearch(applied.current, controller.signal, previous?.nextCursor ?? undefined, token)
      .then(page => settle({
        kind: 'page',
        page: { items: mergePosts(previous?.items ?? [], page.items), nextCursor: page.nextCursor },
      }), fail);
  }, [cancel, token]);

  const loadedScope = useRef<{ token?: string; revision: number } | undefined>(undefined);

  useLayoutEffect(() => {
    if (!visible || (loadedScope.current?.revision === feedRevision && loadedScope.current.token === token)) return;
    loadedScope.current = { token, revision: feedRevision };
    load();
  }, [feedRevision, load, token, visible]);

  useLayoutEffect(() => cancel, [cancel]);

  useLayoutEffect(() => {
    if (visible) return;
    if (pending.current && result.kind === 'loading') loadedScope.current = undefined;
    cancel();
    setFilterOpen(false);
    setResult(current => current.kind === 'page' && current.more === 'loading'
      ? { kind: 'page', page: current.page } : current);
  }, [cancel, visible]);

  useEffect(() => {
    if (!visible) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack, visible]);

  function firstPage() {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    load();
  }

  function search(nextFilters: SearchFilters) {
    Keyboard.dismiss();
    const { circle } = nextFilters;
    applied.current = {
      q: keyword.trim() || undefined,
      ...dateQuery(nextFilters.range),
      ...(circle && { searchLat: circle.center.latitude, searchLng: circle.center.longitude, searchRadiusM: circle.radiusM }),
    };
    setFilters(nextFilters);
    setFilterOpen(false);
    firstPage();
  }

  const page = result.kind === 'page' ? result.page : undefined;
  const more = result.kind === 'page' ? result.more : undefined;

  function nextPage() {
    if (page?.nextCursor && !pending.current) load(page);
  }

  return (
    <Screen showStatusBar={visible}>
      <Header title="Tìm bài đăng" backLabel="Quay lại bảng tin" onBack={onBack} />
      <View style={styles.controls}>
        <TextInput style={styles.input} accessibilityLabel="Từ khóa" placeholder="Tên hoặc mô tả món đồ" placeholderTextColor={colors.muted}
          value={keyword} onChangeText={setKeyword} returnKeyType="search" onSubmitEditing={() => search(filters)} />
        <Pressable style={styles.filter} accessibilityRole="button"
          accessibilityLabel={filterCount ? `Bộ lọc, ${filterCount} tiêu chí đã áp dụng` : 'Bộ lọc'}
          onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}>
          <View accessible={false} style={styles.filterTop} />
          <View accessible={false} style={styles.filterMiddle} />
          <View accessible={false} style={styles.filterBottom} />
          {filterCount > 0 && <Text style={styles.badge}>{filterCount}</Text>}
        </Pressable>
        <Button title="Tìm" tone="primary" onPress={() => search(filters)} />
      </View>
      {filters.circle && <Text style={styles.locationNotice}>
        Trong vùng {filters.circle.radiusM} m · dựa trên khu vực công khai gần đúng
      </Text>}
      <FlatList ref={list} data={page?.items ?? []} keyExtractor={item => item.postId}
        contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <FoundPostCard post={item} onPress={() => {
          cancel();
          onOpenPost(item.postId);
        }} />}
        ListEmptyComponent={result.kind === 'loading' ? <Loading label="Đang tìm bài…" /> :
          result.kind === 'error' ? <Notice message="Chưa tìm được bài." action="Thử lại" onPress={firstPage} /> :
            <Text accessibilityLiveRegion="polite" style={styles.message}>Không tìm thấy bài phù hợp</Text>}
        ListFooterComponent={more === 'loading' ? <Loading label="Đang tải thêm…" /> :
          more === 'error' ? <Notice message="Chưa tải thêm được bài." action="Thử lại" onPress={nextPage} /> :
            more === 'cursor' ? <Notice message="Cần tải lại kết quả từ đầu." action="Tải lại kết quả" onPress={firstPage} /> :
              page?.nextCursor ? <Button title="Xem thêm" onPress={nextPage} /> : undefined}
      />
      {filterOpen && <SearchDateFilter filters={filters} onCancel={() => setFilterOpen(false)} onApply={search} />}
    </Screen>
  );
}

function Loading({ label }: { label: string }) {
  return <View style={styles.notice} accessibilityLiveRegion="polite">
    <ActivityIndicator color={colors.accent} />
    <Text style={styles.message}>{label}</Text>
  </View>;
}

function Notice({ message, action, onPress }: { message: string; action: string; onPress: () => void }) {
  return <View style={styles.notice}>
    <Text accessibilityRole="alert" style={styles.message}>{message}</Text>
    <Button title={action} onPress={onPress} />
  </View>;
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', paddingHorizontal: 18, paddingVertical: 10, gap: 7 },
  input: { flex: 1, minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: 17, paddingHorizontal: 13,
    fontSize: 15, color: colors.ink, backgroundColor: colors.surface },
  filter: { width: 48, minHeight: 50, justifyContent: 'center', alignItems: 'center', gap: 3,
    backgroundColor: colors.soft, borderRadius: 17 },
  filterTop: { height: 2, width: 19, backgroundColor: colors.accent },
  filterMiddle: { height: 2, width: 13, backgroundColor: colors.accent },
  filterBottom: { height: 2, width: 6, backgroundColor: colors.accent },
  badge: { position: 'absolute', right: 3, top: 2, color: colors.surface, backgroundColor: colors.accent,
    borderRadius: 8, minWidth: 15, textAlign: 'center', fontSize: 11, overflow: 'hidden' },
  locationNotice: { color: colors.muted, paddingHorizontal: 18, paddingBottom: 8, fontSize: 13 },
  list: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 18, gap: 10 },
  notice: { alignItems: 'center', padding: 10 },
  message: { color: colors.muted, textAlign: 'center', padding: 8 },
});
