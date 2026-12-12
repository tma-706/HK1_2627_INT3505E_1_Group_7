import { displayLocation, foundTimeLabel } from '../discovery/feed-post';
import PostReturnScreen from '../returns/PostReturnScreen';
import { displayablePhoto } from '../media/photo-uri';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import VerificationQuestionEditor from './VerificationQuestionEditor';
import {
  getMyPost, listMyPostHistory, listMyPostMatchSuggestions, listMyPosts, MyPostsError,
  type HistoryEvent, type MatchSuggestions, type MyPost, type PostType,
} from './my-posts-api';

type Mode = 'initial' | 'refresh' | 'more';
type Failure = { mode: Mode; status: number; cursor: string | null };
type Page<T> = { items: T[]; cursor: string | null; busy?: Mode; error?: Failure };
type Request = { controller: AbortController; deadline?: ReturnType<typeof setTimeout> };
const emptyPage = <T,>(): Page<T> => ({ items: [], cursor: null });

const statuses: Record<MyPost['status'], string> = {
  open: 'Đang mở', pendingReturnConfirmation: 'Chờ xác nhận trao trả', closed: 'Đã đóng', returned: 'Đã trao trả',
};
const visibilities: Record<MyPost['visibility'], string> = {
  visible: 'Đang hiển thị', hidden: 'Đã ẩn', removed: 'Đã gỡ',
};
const eventLabels: Record<HistoryEvent['type'], string> = {
  claimSubmitted: 'Đã gửi yêu cầu nhận đồ', claimReviewed: 'Đã xét duyệt yêu cầu nhận đồ',
  responseSubmitted: 'Đã gửi phản hồi tìm thấy', responseReviewed: 'Đã xét duyệt phản hồi tìm thấy',
  returnUpdated: 'Đã cập nhật việc trao trả',
};

function mergeById<T>(current: T[], incoming: T[], key: (item: T) => string) {
  const seen = new Set(current.map(key));
  const combined = current.slice();
  for (const item of incoming) {
    const id = key(item);
    if (!seen.has(id)) { seen.add(id); combined.push(item); }
  }
  return combined;
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={styles.action}>
    <Text style={styles.actionText}>{label}</Text>
  </Pressable>;
}

function Notice({ message, action, onPress }: { message: string; action?: string; onPress?: () => void }) {
  return <View style={styles.notice}>
    <Text accessibilityRole="alert" style={styles.text}>{message}</Text>
    {action && onPress && <Action label={action} onPress={onPress} />}
  </View>;
}

function Loading() {
  return <ActivityIndicator style={styles.loading} color="#1E4BDD" accessibilityLabel="Đang tải" />;
}

type SuggestionsState = { kind: 'loading' } | { kind: 'ready'; items: MatchSuggestions['items'] }
  | { kind: 'error'; status?: number };

function PostMatchSuggestions({ token, postId, onOpen, onSessionExpired }: {
  token: string; postId: string; onOpen: (foundPostId: string, lostPostId: string) => void;
  onSessionExpired: (status: 401) => void;
}) {
  const [result, setResult] = useState<SuggestionsState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => readWithTimeout<SuggestionsState>(async signal => {
    try {
      const { items } = await listMyPostMatchSuggestions(token, postId, signal);
      return { kind: 'ready', items };
    } catch (error) {
      if (error instanceof MyPostsError) return { kind: 'error', status: error.status };
      throw error;
    }
  }, value => {
    if (value.kind === 'error' && value.status === 401) onSessionExpired(401);
    else setResult(value);
  }, () => setResult({ kind: 'error' }), 25_000), [attempt, onSessionExpired, postId, token]);

  return <View style={styles.detailBlock}>
    <Text accessibilityRole="header" style={styles.title}>Bài nhặt gợi ý</Text>
    {result.kind === 'loading' && <ActivityIndicator color={colors.accent} accessibilityLabel="Đang tìm bài nhặt phù hợp" />}
    {result.kind === 'error' && (result.status === 403 || result.status === 404
      ? <Notice message="Gợi ý không khả dụng cho bài viết này." />
      : <Notice message="Chưa tải được gợi ý." action="Thử lại" onPress={() => {
          setResult({ kind: 'loading' });
          setAttempt(previous => previous + 1);
        }} />)}
    {result.kind === 'ready' && (result.items.length === 0
      ? <Text style={styles.muted}>Chưa tìm thấy bài nhặt phù hợp.</Text>
      : result.items.map(item => <Pressable key={item.candidatePostId} accessibilityRole="button"
          accessibilityLabel={`Mở bài nhặt ${item.title}`} style={styles.detailCard}
          onPress={() => onOpen(item.candidatePostId, postId)}>
          <Text style={styles.title}>{item.title}</Text>
          <Text style={styles.muted}>{displayLocation(item.areaId)} · {foundTimeLabel(item.occurredAt)}</Text>
          <Text style={styles.text} numberOfLines={2}>{item.description}</Text>
          <Text style={styles.count}>Điểm tương đồng {item.score.toLocaleString('vi-VN', { maximumFractionDigits: 3 })}</Text>
        </Pressable>))}
  </View>;
}

function PostPhoto({ photo, full = false }: { photo?: MyPost['photos'][number]; full?: boolean }) {
  const [failed, setFailed] = useState(false);
  const frame = full ? styles.galleryImage : styles.photo;
  return photo && displayablePhoto(photo.url) && !failed
    ? <Image source={{ uri: photo.url }} accessibilityLabel={photo.altText ?? 'Ảnh đồ vật'}
        resizeMode="cover" style={frame} onError={() => setFailed(true)} />
    : <View style={[frame, styles.placeholder]}><Text style={styles.muted}>Ảnh</Text></View>;
}

function PostFacts({ post }: { post: MyPost }) {
  const count = post.type === 'found' ? post.newClaimCount : post.newResponseCount;
  return <>
    <Text style={styles.muted}>Đăng {new Date(post.publishedAt).toLocaleDateString('vi-VN')}</Text>
    <Text style={styles.muted}>Xử lý · {statuses[post.status]}</Text>
    <Text style={styles.muted}>Hiển thị · {visibilities[post.visibility]}</Text>
    <Text style={styles.count}>{count} {post.type === 'found' ? 'yêu cầu nhận đồ' : 'phản hồi'} chờ duyệt</Text>
  </>;
}

function pageMessage(failure: Failure, history = false) {
  if (failure.status === 400) {
    return failure.mode === 'more' ? 'Trang này không còn khả dụng. Hãy tải lại từ đầu.'
      : history ? 'Không thể mở lịch sử.' : 'Không thể mở danh sách bài viết.';
  }
  if (failure.mode === 'refresh') return 'Chưa làm mới được danh sách.';
  if (failure.mode === 'more') return history ? 'Chưa tải thêm được lịch sử.' : 'Chưa tải thêm được bài viết.';
  return history ? 'Chưa tải được lịch sử.' : 'Chưa tải được bài viết.';
}

export default function MyPostsFlow({ token, onBack, onLogin, onQuestionLogin, onOpenSuggestedPost, initialType = 'lost', initialPostId,
  initialEditQuestions = false, profileHeader, profileTabs }: {
  token: string; onBack: () => void; onLogin: () => void; initialType?: PostType; initialPostId?: string;
  onQuestionLogin: (postId: string) => void; initialEditQuestions?: boolean;
  onOpenSuggestedPost: (foundPostId: string, lostPostId: string) => void;
  profileHeader?: ReactNode; profileTabs?: ReactNode;
}) {
  const [type, setType] = useState<PostType>(initialType);
  const [list, setList] = useState<Page<MyPost>>(emptyPage);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<MyPost>();
  const [returnTarget, setReturnTarget] = useState<string>();
  const [detailError, setDetailError] = useState<number>();
  const [editingQuestions, setEditingQuestions] = useState(initialEditQuestions);
  const [questionLoginTarget, setQuestionLoginTarget] = useState<string>();
  const [history, setHistory] = useState<Page<HistoryEvent>>(emptyPage);
  const [terminal, setTerminal] = useState<401 | 403>();
  const [renderMeasure, setRenderMeasure] = useState<number>();
  const listRef = useRef<FlatList<MyPost>>(null);
  const active = useRef<Request | null>(null);
  const context = useRef<{ type: PostType; post?: string; terminal?: 401 | 403 }>({ type: initialType });
  const offset = useRef(0);
  const restoreOffset = useRef<number | undefined>(undefined);

  const cancel = useCallback(() => {
    const current = active.current;
    active.current = null;
    if (current) {
      clearTimeout(current.deadline);
      current.controller.abort();
    }
  }, []);

  const closeAccess = useCallback((status: 401 | 403) => {
    cancel();
    context.current.terminal = status;
    setList(emptyPage());
    setDetail(undefined);
    setDetailError(undefined);
    setHistory(emptyPage());
    setRenderMeasure(undefined);
    setTerminal(status);
  }, [cancel]);

  function request<T>(load: (signal: AbortSignal) => Promise<T>, success: (value: T) => void, failure: (status: number) => void) {
    cancel();
    const current: Request = { controller: new AbortController() };
    active.current = current;
    function settle(callback: () => void) {
      if (active.current !== current) return;
      clearTimeout(current.deadline);
      active.current = null;
      callback();
    }
    current.deadline = setTimeout(() => {
      settle(() => failure(0));
      current.controller.abort();
    }, 12_000);
    void load(current.controller.signal).then(
      value => settle(() => success(value)),
      error => settle(() => {
        const status = error instanceof MyPostsError ? error.status : 0;
        if (status === 401) closeAccess(status);
        else failure(status);
      }),
    );
  }

  function loadList(filter: PostType, mode: Mode, cursor: string | null = null) {
    if (context.current.terminal || context.current.type !== filter || context.current.post) return;
    if (mode === 'more' && (active.current || !cursor)) return;
    setRenderMeasure(undefined);
    setList(previous => ({ ...(mode === 'initial' ? emptyPage<MyPost>() : previous), busy: mode, error: undefined }));
    const startedAt = performance.now();
    request(signal => listMyPosts(token, filter, cursor, signal), page => {
      setList(previous => ({
        items: mergeById(mode === 'more' ? previous.items : [], page.items, item => item.postId),
        cursor: page.nextCursor,
      }));
      if (__DEV__) setRenderMeasure(startedAt);
    }, status => {
      if (status === 403) closeAccess(status);
      else setList(previous => ({
        ...previous, busy: undefined, cursor: status === 400 ? null : previous.cursor, error: { status, mode, cursor },
      }));
    });
  }

  function loadHistory(id: string, mode: Mode, cursor: string | null = null) {
    if (context.current.terminal || context.current.post !== id) return;
    if (mode === 'more' && (active.current || !cursor)) return;
    setHistory(previous => ({ ...(mode === 'initial' ? emptyPage<HistoryEvent>() : previous),
      busy: mode, error: undefined }));
    request(signal => listMyPostHistory(token, id, cursor, signal), page => {
      setHistory(previous => ({
        items: mergeById(mode === 'more' ? previous.items : [], page.items, item => item.eventId),
        cursor: page.nextCursor,
      }));
    }, status => {
      if (status === 403 || status === 404) denyDetail(status);
      else setHistory(previous => ({
        ...previous, busy: undefined, cursor: status === 400 ? null : previous.cursor, error: { mode, status, cursor },
      }));
    });
  }

  function denyDetail(status: number) {
    setEditingQuestions(false);
    setDetail(undefined);
    setHistory(emptyPage());
    setDetailError(status);
  }

  function openDetail(id: string) {
    if (context.current.terminal || context.current.post === id && active.current) return;
    context.current.post = id;
    setSelected(id);
    setRenderMeasure(undefined);
    setList(previous => ({ ...previous, busy: undefined }));
    setDetail(undefined);
    setDetailError(undefined);
    setHistory(emptyPage());
    request(signal => getMyPost(token, id, signal), post => {
      setDetail(post);
      loadHistory(id, 'initial');
    }, denyDetail);
  }

  function selectTab(filter: PostType) {
    if (context.current.type === filter) return;
    offset.current = 0;
    restoreOffset.current = undefined;
    context.current.type = filter;
    setType(filter);
    loadList(filter, 'initial');
  }

  function back() {
    if (editingQuestions && detail) { setEditingQuestions(false); return; }
    if (terminal === 401) { onLogin(); return; }
    if (terminal === 403 || !context.current.post) { cancel(); onBack(); return; }
    cancel();
    context.current.post = undefined;
    restoreOffset.current = offset.current;
    setSelected(undefined);
    setDetail(undefined);
    setHistory(emptyPage());
    setDetailError(undefined);
    if (detailError === 404 || !list.items.length && !list.error) {
      restoreOffset.current = undefined;
      offset.current = 0;
      loadList(type, 'initial');
    }
  }

  useLayoutEffect(() => {
    if (initialPostId) openDetail(initialPostId);
    else loadList(initialType, 'initial');
    return cancel;
  // The parent remounts the flow when the authenticated session changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (returnTarget) { setReturnTarget(undefined); openDetail(returnTarget); }
      else back();
      return true;
    });
    return () => subscription.remove();
  });

  useEffect(() => {
    if (selected || terminal || renderMeasure === undefined) return;
    const frame = requestAnimationFrame(() => {
      console.info('My posts page render diagnostic', Math.round(performance.now() - renderMeasure));
      setRenderMeasure(previous => previous === renderMeasure ? undefined : previous);
    });
    return () => cancelAnimationFrame(frame);
  }, [renderMeasure, selected, terminal]);

  function retryList(error: Failure) {
    if (error.status === 400 && error.mode === 'initial') { back(); return; }
    if (error.status === 400) { loadList(type, 'initial'); return; }
    loadList(type, error.mode, error.cursor);
  }

  function retryHistory(error: Failure) {
    if (!selected) return;
    if (error.status === 400) loadHistory(selected, 'initial');
    else loadHistory(selected, error.mode, error.cursor);
  }

  if (returnTarget && detail?.postId === returnTarget && !terminal) return <PostReturnScreen
    key={returnTarget} token={token} postId={returnTarget} postType={detail.type}
    initialActions={detail.returnActions}
    readActions={async signal => (await getMyPost(token, returnTarget, signal)).returnActions}
    onLogin={() => { setReturnTarget(undefined); closeAccess(401); }}
    onBack={() => { setReturnTarget(undefined); openDetail(returnTarget); }} />;

  if (editingQuestions && detail?.type === 'found' && !terminal) return <Screen>
    <Header title="Câu hỏi xác minh" onBack={back} />
    <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      <VerificationQuestionEditor key={detail.postId} token={token}
        target={{ kind: 'post', id: detail.postId }} onLogin={() => onQuestionLogin(detail.postId)}
        onDenied={status => {
          if (status === 401) {
            setQuestionLoginTarget(detail.postId);
            closeAccess(status);
          } else {
            cancel();
            denyDetail(status);
          }
        }} />
    </ScrollView>
  </Screen>;

  return <Screen>
    {terminal === 401 ? <Text accessibilityRole="header" style={styles.heading}>Bài viết của tôi</Text>
      : <Header title={selected && !terminal ? 'Chi tiết bài viết' : profileHeader ? 'Hồ sơ' : 'Bài viết của tôi'}
          onBack={back} />}
    {terminal ? terminal === 401
      ? <Notice message="Phiên đã hết hạn. Hãy đăng nhập lại để tiếp tục." action="Đăng nhập"
        onPress={() => questionLoginTarget ? onQuestionLogin(questionLoginTarget) : onLogin()} />
      : <Notice message="Không thể truy cập." />
      : <>
        <View style={selected ? styles.hidden : styles.content} accessibilityElementsHidden={Boolean(selected)}
          importantForAccessibility={selected ? 'no-hide-descendants' : 'auto'}>
          {profileHeader}
          <View style={styles.tabs}>
            {(['lost', 'found'] as const).map(value => <Pressable key={value} accessibilityRole="tab"
              accessibilityState={{ selected: type === value }} onPress={() => selectTab(value)}
              style={[styles.tab, type === value && styles.tabActive]}>
              <Text style={[styles.text, type === value && styles.count]}>{value === 'lost' ? 'Bài mất' : 'Bài nhặt'}</Text>
            </Pressable>)}
          </View>
          <FlatList ref={listRef} key={type} data={list.items} keyExtractor={post => post.postId}
            contentContainerStyle={styles.list}
            scrollEventThrottle={16}
            onScroll={event => { if (!context.current.post && restoreOffset.current === undefined) offset.current = event.nativeEvent.contentOffset.y; }}
            onLayout={() => {
              if (!context.current.post && restoreOffset.current !== undefined) {
                listRef.current?.scrollToOffset({ offset: restoreOffset.current, animated: false });
                restoreOffset.current = undefined;
              }
            }}
            refreshing={list.busy === 'refresh'} onRefresh={() => loadList(type, 'refresh')}
            onEndReachedThreshold={0.25}
            onEndReached={() => { if (!list.error && !list.busy) loadList(type, 'more', list.cursor); }}
            ListHeaderComponent={list.error?.mode === 'refresh'
              ? <Notice message={pageMessage(list.error)} action="Thử lại" onPress={() => retryList(list.error!)} /> : undefined}
            ListEmptyComponent={list.busy === 'initial' ? <Loading /> : list.error?.mode === 'initial'
              ? <Notice message={pageMessage(list.error)} action={list.error.status === 400 ? undefined : 'Thử lại'}
                  onPress={() => retryList(list.error!)} />
              : !list.error && !list.busy ? <Notice message={type === 'lost' ? 'Chưa có bài mất.' : 'Chưa có bài nhặt.'} /> : undefined}
            ListFooterComponent={list.busy === 'more' ? <Loading /> : list.error?.mode === 'more'
              ? <Notice message={pageMessage(list.error)} action={list.error.status === 400 ? 'Tải lại từ đầu' : 'Thử lại'}
                  onPress={() => retryList(list.error!)} /> : undefined}
            renderItem={({ item, index }) => <Pressable accessibilityRole="button" style={styles.row}
              testID={process.env.EXPO_PUBLIC_MOBILE_PERF === '1' && index === 0 && list.items.length === 20
                ? 'mobile-perf-post-page-ready' : undefined}
              onPress={() => openDetail(item.postId)}>
              <PostPhoto key={item.photos?.[0]?.url} photo={item.photos?.[0]} />
              <View style={styles.facts}><Text style={styles.title}>{item.title}</Text><PostFacts post={item} /></View>
            </Pressable>} />
          {profileTabs}
        </View>
        {selected && (detailError !== undefined
          ? <Notice message={detailError === 404 ? 'Bài viết không khả dụng.'
            : detailError === 403 ? 'Không thể truy cập.'
            : detailError === 400 ? 'Không thể mở bài viết.' : 'Chưa tải được chi tiết bài viết.'}
            action={detailError === 400 || detailError === 403 || detailError === 404 ? 'Quay lại danh sách' : 'Thử lại'}
            onPress={detailError === 400 || detailError === 403 || detailError === 404 ? back : () => openDetail(selected)} />
          : !detail ? <Loading /> : <FlatList key={selected} data={history.items} keyExtractor={event => event.eventId}
            contentContainerStyle={styles.list} style={styles.content} onEndReachedThreshold={0.25}
            onEndReached={() => { if (!history.error && !history.busy) loadHistory(selected, 'more', history.cursor); }}
            ListHeaderComponent={<>
              <View style={styles.detailBlock}>
                <Text accessibilityRole="header" style={styles.itemTitle}>{detail.title}</Text>
                <View style={styles.detailMeta}>
                  <Text style={styles.muted}>{detail.type === 'found' ? 'Bài nhặt' : 'Bài mất'} · Đăng {new Date(detail.publishedAt).toLocaleDateString('vi-VN')}</Text>
                  <Text style={styles.statusPill}>{statuses[detail.status]}</Text>
                </View>
                {detail.photos.length > 0 && <View style={styles.gallery}>
                  {detail.photos.map(photo => <View key={photo.imageId + ':' + photo.url}
                    style={[styles.galleryTile, detail.photos.length === 1 && styles.singleGalleryTile]}>
                    <PostPhoto photo={photo} full />
                  </View>)}
                </View>}
                <View style={styles.detailCard}>
                  <Text style={styles.detailLabel}>{detail.type === 'found' ? 'Nơi nhặt' : 'Nơi có thể làm mất'}</Text>
                  <Text style={styles.text}>{displayLocation(detail.areaId, detail.publicLocationLabel)}</Text>
                  <Text style={styles.detailLabel}>{detail.type === 'found' ? 'Thời gian nhặt' : detail.occurredUntil ? 'Khoảng thời gian bị mất' : 'Thời gian bị mất'}</Text>
                  <Text style={styles.text}>{foundTimeLabel(detail.occurredAt)}
                    {detail.occurredUntil ? ` – ${foundTimeLabel(detail.occurredUntil)}` : ''}</Text>
                  <Text style={styles.muted}>Hiển thị · {visibilities[detail.visibility]}</Text>
                  <View style={styles.description}>
                    <Text style={styles.count}>{detail.privateNote?.trim() ? 'Mô tả' : 'Mô tả bài viết'}</Text>
                    {detail.privateNote?.trim() ? <>
                      <Text style={styles.muted}>Không hiển thị công khai</Text>
                      <Text style={styles.text}>{detail.privateNote}</Text>
                    </> : <Text style={styles.text}>{detail.description?.trim() || 'Chưa có mô tả.'}</Text>}
                  </View>
                </View>
                {detail.privateNote?.trim() && detail.description?.trim() && <View style={styles.detailCard}>
                  <Text style={styles.detailLabel}>Mô tả bài viết</Text>
                  <Text style={styles.text}>{detail.description}</Text>
                </View>}
                {detail.type === 'found' && <Button title="Sửa câu hỏi xác minh" onPress={() => setEditingQuestions(true)} />}
                {detail.returnActions && <Pressable accessibilityRole="button" accessibilityLabel="Đóng bài và trao trả"
                  onPress={() => setReturnTarget(detail.postId)}
                  style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
                  <Text style={styles.actionText}>{detail.returnActions.canClose ? 'Đóng bài'
                    : detail.returnActions.canReopen ? 'Mở lại bài' : 'Đóng bài và trao trả'}</Text>
                </Pressable>}
              </View>
              {detail.type === 'lost' && detail.status === 'open' && detail.visibility === 'visible' &&
                <PostMatchSuggestions key={detail.postId} token={token} postId={detail.postId}
                  onOpen={onOpenSuggestedPost} onSessionExpired={closeAccess} />}
              <Text accessibilityRole="header" style={styles.title}>Lịch sử tương tác</Text>
            </>}
            ListEmptyComponent={history.busy === 'initial' ? <Loading /> : history.error?.mode === 'initial'
              ? <Notice message={pageMessage(history.error, true)} action="Tải lại lịch sử"
                  onPress={() => retryHistory(history.error!)} />
              : !history.busy ? <Notice message="Chưa có sự kiện." /> : undefined}
            ListFooterComponent={history.busy === 'more' ? <Loading /> : history.error?.mode === 'more'
              ? <Notice message={pageMessage(history.error, true)}
                  action={history.error.status === 400 ? 'Tải lại từ đầu' : 'Thử tải thêm lần nữa'}
                  onPress={() => retryHistory(history.error!)} /> : undefined}
            renderItem={({ item }) => <View style={styles.event}>
              <Text style={styles.text}>{eventLabels[item.type]}</Text>
              <Text style={styles.muted}>{new Date(item.occurredAt).toLocaleString('vi-VN')}</Text>
            </View>} />)}
      </>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { flex: 1 },
  hidden: { display: 'none' },
  heading: { padding: 18, color: colors.ink, fontSize: 23, fontWeight: '800' },
  tabs: { paddingHorizontal: 16, flexDirection: 'row', backgroundColor: colors.surface },
  tab: { flex: 1, minHeight: 48, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderColor: 'transparent' },
  tabActive: { borderColor: colors.accent },
  action: { minHeight: 48, paddingHorizontal: 8, justifyContent: 'center' },
  actionText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  list: { padding: 16, gap: 12, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 12, backgroundColor: colors.surface, padding: 12 },
  detailBlock: { gap: 12, marginBottom: 16 },
  itemTitle: { color: colors.ink, fontSize: 28, fontWeight: '800' },
  detailMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  statusPill: { color: colors.accent, fontWeight: '700', backgroundColor: colors.soft,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14 },
  close: { minHeight: 50, justifyContent: 'center', alignItems: 'center', borderWidth: 1,
    borderColor: colors.accent, borderRadius: 18, padding: 10 },
  closePressed: { backgroundColor: colors.soft },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  galleryTile: { width: '48%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.soft },
  singleGalleryTile: { width: '100%', aspectRatio: 1.22 },
  galleryImage: { width: '100%', height: '100%' },
  detailCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    padding: 14, gap: 5, borderRadius: 14 },
  detailLabel: { color: colors.muted, fontWeight: '700' },
  description: { backgroundColor: colors.soft, marginTop: 8, borderRadius: 12, padding: 12, gap: 4 },
  facts: { flex: 1, gap: 4 },
  photo: { width: 62, height: 62, borderRadius: 8 },
  placeholder: { backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  text: { color: colors.ink, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 14 },
  count: { color: colors.accent, fontWeight: '600', fontSize: 14 },
  event: { padding: 12, gap: 4, backgroundColor: colors.surface, borderRadius: 12 },
  notice: { alignItems: 'center', padding: 16, gap: 4 },
  loading: { margin: 20 },
});
