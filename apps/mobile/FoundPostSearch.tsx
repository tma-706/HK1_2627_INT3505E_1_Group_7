import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, Keyboard, Pressable, StatusBar, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  loadPublicPosts, PublicFeedError, type FoundPostSearchQuery, type PublicPost, type PublicPostPage,
} from '@lost-found/public-feed';
import FoundPostCard, { mergePosts } from './FoundPostCard';
import SearchDateFilter, { dateQuery, type DateRange } from './SearchDateFilter';

type Result = { kind: 'loading' | 'error' } | {
  kind: 'page';
  page: PublicPostPage;
  more?: 'loading' | 'error' | 'cursor';
};

export default function FoundPostSearch({ visible, onBack, onOpenPost }: {
  visible: boolean;
  onBack: () => void;
  onOpenPost: (postId: string) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [range, setRange] = useState<DateRange>();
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
    }, 12_000);
    pending.current = { controller, timer };
    setResult(previous ? { kind: 'page', page: previous, more: 'loading' } : { kind: 'loading' });
    void loadPublicPosts(process.env.EXPO_PUBLIC_GATEWAY_URL, controller.signal,
      previous?.nextCursor ?? undefined, applied.current)
      .then(page => settle({
        kind: 'page',
        page: { items: mergePosts(previous?.items ?? [], page.items), nextCursor: page.nextCursor },
      }), fail);
  }, [cancel]);

  useLayoutEffect(() => {
    load();
    return cancel;
  }, [cancel, load]);

  useLayoutEffect(() => {
    if (visible) return;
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

  function search(nextRange: DateRange | undefined) {
    Keyboard.dismiss();
    applied.current = { q: keyword.trim() || undefined, ...dateQuery(nextRange) };
    setRange(nextRange);
    setFilterOpen(false);
    firstPage();
  }

  const page = result.kind === 'page' ? result.page : undefined;
  const more = result.kind === 'page' ? result.more : undefined;

  function nextPage() {
    if (page?.nextCursor && !pending.current) load(page);
  }

  return (
    <SafeAreaView style={styles.screen}>
      {visible && <StatusBar barStyle="dark-content" />}
      <View style={styles.header}>
        <Action label="‹" accessibilityLabel="Quay lại bảng tin" onPress={onBack} />
        <Text accessibilityRole="header" style={styles.heading}>Tìm bài đăng</Text>
      </View>
      <View style={styles.controls}>
        <TextInput style={styles.input} accessibilityLabel="Từ khóa" placeholder="Nhập từ khóa"
          value={keyword} onChangeText={setKeyword} returnKeyType="search" onSubmitEditing={() => search(range)} />
        <Pressable style={styles.filter} accessibilityRole="button"
          accessibilityLabel={range ? 'Bộ lọc, 1 tiêu chí đã áp dụng' : 'Bộ lọc'}
          onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}>
          <View accessible={false} style={styles.filterTop} />
          <View accessible={false} style={styles.filterMiddle} />
          <View accessible={false} style={styles.filterBottom} />
          {range && <Text style={styles.badge}>1</Text>}
        </Pressable>
        <Action label="Tìm" primary onPress={() => search(range)} />
      </View>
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
              page?.nextCursor ? <Action label="Xem thêm" onPress={nextPage} /> : undefined}
      />
      {filterOpen && <SearchDateFilter range={range} onCancel={() => setFilterOpen(false)} onApply={search} />}
    </SafeAreaView>
  );
}

function Action({ label, accessibilityLabel, onPress, primary }: {
  label: string; accessibilityLabel?: string; onPress: () => void; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
    style={[styles.action, primary && styles.primary]}>
    <Text style={[styles.actionLabel, primary && styles.primaryLabel]}>{label}</Text>
  </Pressable>;
}

function Loading({ label }: { label: string }) {
  return <View style={styles.notice} accessibilityLiveRegion="polite">
    <ActivityIndicator color="#1E4BDD" />
    <Text style={styles.message}>{label}</Text>
  </View>;
}

function Notice({ message, action, onPress }: { message: string; action: string; onPress: () => void }) {
  return <View style={styles.notice}>
    <Text accessibilityRole="alert" style={styles.message}>{message}</Text>
    <Action label={action} onPress={onPress} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F3F6FA' },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF', paddingHorizontal: 8 },
  heading: { flex: 1, color: '#10192C', fontSize: 23, fontWeight: '800' },
  controls: { flexDirection: 'row', padding: 12, gap: 8, backgroundColor: '#FFF' },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: '#ABB8CF', borderRadius: 12, paddingHorizontal: 12,
    fontSize: 16, color: '#10192C' },
  action: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 12 },
  actionLabel: { color: '#1E4BDD', fontWeight: '700', fontSize: 16 },
  primary: { backgroundColor: '#1E4BDD' },
  primaryLabel: { color: '#FFF' },
  filter: { width: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center', gap: 3,
    borderColor: '#ABB8CF', borderWidth: 1, borderRadius: 12 },
  filterTop: { height: 2, width: 19, backgroundColor: '#1E4BDD' },
  filterMiddle: { height: 2, width: 13, backgroundColor: '#1E4BDD' },
  filterBottom: { height: 2, width: 6, backgroundColor: '#1E4BDD' },
  badge: { position: 'absolute', right: 2, top: 0, color: '#FFF', backgroundColor: '#1E4BDD',
    borderRadius: 8, minWidth: 15, textAlign: 'center', fontSize: 11, overflow: 'hidden' },
  list: { flexGrow: 1, padding: 12, gap: 10 },
  notice: { alignItems: 'center', padding: 10 },
  message: { color: '#405675', textAlign: 'center', padding: 8 },
});
