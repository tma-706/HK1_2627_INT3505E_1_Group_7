import { displayLocation, foundTimeLabel } from '../discovery/feed-post';
import PostReturnScreen from '../returns/PostReturnScreen';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { gateway } from '../../shared/api/gateway';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import VerificationQuestionEditor from './VerificationQuestionEditor';
import { conversationColors } from '../claims/ConversationDesign';
import { listMatchSuggestions } from '../matching/matching-api';
import MatchSuggestionsPanel from '../matching/MatchSuggestionsPanel';
import type { SuggestionRemoval } from '../matching/use-suggestion-removals';
import {
  getMyPost, listMyPostHistory, listMyPosts, MyPostsError, renewLostSearch, type HistoryEvent, type MyPost, type PostType,
} from './my-posts-api';

type Mode = 'initial' | 'refresh' | 'more';
type Failure = { mode: Mode; status: number; cursor: string | null };
type Page<T> = { items: T[]; cursor: string | null; busy?: Mode; error?: Failure };
type Request = { controller: AbortController; deadline?: ReturnType<typeof setTimeout> };
const emptyPage = <T,>(): Page<T> => ({ items: [], cursor: null });

const statuses: Record<MyPost['status'], string> = {
  open: 'Đang mở', pendingReturnConfirmation: 'Chờ xác nhận trao trả', closed: 'Đã đóng', returned: 'Đã trao trả',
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
  return <ActivityIndicator style={styles.loading} color={colors.accent} accessibilityLabel="Đang tải" />;
}

function PostPhoto({ photo, postId, token, full = false }: {
  photo?: MyPost['photos'][number]; postId: string; token: string; full?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const frame = full ? styles.galleryImage : styles.photo;
  return photo && !failed
    ? <Image source={{
        uri: gateway(`me/posts/${encodeURIComponent(postId)}/photos/${encodeURIComponent(photo.imageId)}`),
        headers: { Authorization: `Bearer ${token}` },
      }} accessibilityLabel={photo.altText ?? 'Ảnh đồ vật'}
        resizeMode="cover" style={frame} onError={() => setFailed(true)} />
    : <View style={[frame, styles.placeholder]}><Text style={styles.muted}>Ảnh</Text></View>;
}

function lostExpired(post: MyPost) {
  return post.status === 'open' && !!post.lostSearchExpiresAt && +new Date(post.lostSearchExpiresAt) <= Date.now();
}

function postStatus(post: MyPost) {
  return lostExpired(post) ? 'Hết hạn' : statuses[post.status];
}

function PostFacts({ post }: { post: MyPost }) {
  return <>
    <Text style={styles.muted}>Đăng {new Date(post.publishedAt).toLocaleDateString('vi-VN')}</Text>
    <Text style={styles.muted}>Xử lý · {postStatus(post)}</Text>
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

export default function MyPostsFlow({ token, onBack, onLogin, onQuestionLogin, initialType = 'lost', initialPostId,
  initialEditQuestions = false, focusSuggestions, profileHeader, profileTabs, onOpenSuggestedPost, suggestionRemovals, onDismissed, onRestored, onCloseNotice }: {
  token: string; onBack: () => void; onLogin: () => void; initialType?: PostType; initialPostId?: string;
  onQuestionLogin: (postId: string) => void; initialEditQuestions?: boolean;
  focusSuggestions?: boolean;
  profileHeader?: ReactNode; profileTabs?: ReactNode;
  onOpenSuggestedPost: (foundId: string, lostId: string) => void;
  suggestionRemovals?: SuggestionRemoval[];
  onDismissed: (removal: SuggestionRemoval) => void;
  onRestored: (foundPostId: string) => void;
  onCloseNotice: (foundPostId: string) => void;
}) {
  const [type, setType] = useState<PostType>(initialType);
  const [list, setList] = useState<Page<MyPost>>(emptyPage);
  const [visiblePosts, setVisiblePosts] = useState<string[]>([]);
  const [suggestionCounts, setSuggestionCounts] = useState<Record<string, number>>({});
  const cachedCounts = useRef<Record<string, number>>({});
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 40 });
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: { item: MyPost }[] }) => {
    setVisiblePosts(viewableItems.map(({ item }) => item.postId));
  });
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<MyPost>();
  const [returnTarget, setReturnTarget] = useState<string>();
  const [renewal, setRenewal] = useState<'pending' | 'done' | 'failed'>();
  const [, refreshDeadline] = useState(0);
  const [detailError, setDetailError] = useState<number>();
  const [editingQuestions, setEditingQuestions] = useState(initialEditQuestions);
  const [questionLoginTarget, setQuestionLoginTarget] = useState<string>();
  const [history, setHistory] = useState<Page<HistoryEvent>>(emptyPage);
  const [terminal, setTerminal] = useState<401 | 403>();
  const [renderMeasure, setRenderMeasure] = useState<number>();
  const detailRef = useRef<FlatList<HistoryEvent>>(null);
  const focusedSuggestions = useRef(false);
  const listRef = useRef<FlatList<MyPost>>(null);
  const active = useRef<Request | null>(null);
  const context = useRef<{ type: PostType; post?: string; terminal?: 401 | 403 }>({ type: initialType });
  const offset = useRef(0);
  const restoreOffset = useRef<number | undefined>(undefined);

  function cancel() {
    const current = active.current;
    active.current = null;
    if (current) {
      clearTimeout(current.deadline);
      current.controller.abort();
    }
  }

  function closeAccess(status: 401 | 403) {
    cancel();
    context.current.terminal = status;
    setList(emptyPage());
    setDetail(undefined);
    setDetailError(undefined);
    setHistory(emptyPage());
    setRenderMeasure(undefined);
    setTerminal(status);
  }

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
    if (mode !== 'more') { cachedCounts.current = {}; setSuggestionCounts({}); }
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
    setRenewal(undefined);
    setHistory(emptyPage());
    request(signal => getMyPost(token, id, signal), post => {
      setDetail(post);
      if (post.type === 'found') loadHistory(id, 'initial');
    }, denyDetail);
  }

  function renew(post: MyPost) {
    if (active.current) return;
    setRenewal('pending');
    request(signal => renewLostSearch(token, post.postId, signal), ({ lostSearchExpiresAt }) => {
      setDetail({ ...post, lostSearchExpiresAt });
      setList(previous => ({
        ...previous,
        items: previous.items.map(item => item.postId === post.postId ? { ...item, lostSearchExpiresAt } : item),
      }));
      setRenewal('done');
    }, () => setRenewal('failed'));
  }

  useEffect(() => {
    if (detail?.status !== 'open' || !detail.lostSearchExpiresAt) return;
    const remaining = +new Date(detail.lostSearchExpiresAt) - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => refreshDeadline(value => value + 1), remaining);
    return () => clearTimeout(timer);
  }, [detail]);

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
    if (terminal === 403 || !context.current.post || (focusSuggestions && selected === initialPostId)) { cancel(); onBack(); return; }
    cancel();
    context.current.post = undefined;
    restoreOffset.current = offset.current;
    if (type === 'lost' && selected) {
      delete cachedCounts.current[selected];
      setSuggestionCounts({ ...cachedCounts.current });
    }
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

  useEffect(() => {
    if (type !== 'lost' || selected || terminal || list.busy === 'refresh' || list.busy === 'initial') return;
    const eligible = new Set(list.items.filter(post => post.status === 'open' && post.visibility === 'visible'
      && !lostExpired(post)).map(post => post.postId));
    const ids = visiblePosts.filter(id => eligible.has(id) && !Object.hasOwn(cachedCounts.current, id));
    let stop: (() => void) | undefined;
    function readNext(index: number) {
      const id = ids[index];
      if (!id) return;
      // Read the same eligible suggestions as the detail view, only for visible rows.
      stop = readWithTimeout(signal => listMatchSuggestions(token, id, signal), result => {
        if (result.state !== 'processing') {
          cachedCounts.current = { ...cachedCounts.current, [id]: result.items.length };
          setSuggestionCounts(cachedCounts.current);
        }
        readNext(index + 1);
      }, () => readNext(index + 1), 25_000);
    }
    readNext(0);
    return () => stop?.();
  }, [type, token, selected, terminal, list.items, list.busy, visiblePosts]);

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
            extraData={suggestionCounts} viewabilityConfig={viewabilityConfig.current}
            onViewableItemsChanged={onViewableItemsChanged.current}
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
            renderItem={({ item, index }) => {
              const count = item.type === 'found' ? item.newClaimCount : suggestionCounts[item.postId] ?? 0;
              const badge = count > 99 ? '99+' : String(count);
              return <Pressable accessibilityRole="button" style={styles.row}
              testID={process.env.EXPO_PUBLIC_MOBILE_PERF === '1' && index === 0 && list.items.length === 20
                ? 'mobile-perf-post-page-ready' : undefined}
              onPress={() => openDetail(item.postId)}>
              <PostPhoto key={item.photos?.[0]?.url} photo={item.photos?.[0]} postId={item.postId} token={token} />
              <View style={styles.facts}>
                <View style={styles.titleLine}>
                  <Text numberOfLines={1} style={[styles.title, styles.rowTitle]}>{item.title}</Text>
                  {count > 0 && <Text style={styles.badge}
                    accessibilityLabel={`${count} ${item.type === 'found' ? 'yêu cầu nhận đồ' : 'gợi ý'}`}>{badge}</Text>}
                </View>
                <PostFacts post={item} />
              </View>
              <View style={styles.chevron} aria-hidden />
            </Pressable>;
            }} />
          {profileTabs}
        </View>
        {selected && (detailError !== undefined
          ? <Notice message={detailError === 404 ? 'Bài viết không khả dụng.'
            : detailError === 403 ? 'Không thể truy cập.'
            : detailError === 400 ? 'Không thể mở bài viết.' : 'Chưa tải được chi tiết bài viết.'}
            action={detailError === 400 || detailError === 403 || detailError === 404 ? 'Quay lại danh sách' : 'Thử lại'}
            onPress={detailError === 400 || detailError === 403 || detailError === 404 ? back : () => openDetail(selected)} />
          : !detail ? <Loading /> : <FlatList ref={detailRef} key={selected} data={history.items} keyExtractor={event => event.eventId}
            contentContainerStyle={styles.list} style={styles.content} onEndReachedThreshold={0.25}
            onEndReached={() => {
              if (detail.type === 'found' && !history.error && !history.busy) loadHistory(selected, 'more', history.cursor);
            }}
            ListHeaderComponent={<>
              <View style={styles.detailBlock}>
                <Text accessibilityRole="header" style={styles.itemTitle}>{detail.title}</Text>
                <View style={styles.detailMeta}>
                  <Text style={styles.muted}>{detail.type === 'found' ? 'Bài nhặt' : 'Bài mất'} · Đăng {new Date(detail.publishedAt).toLocaleDateString('vi-VN')}</Text>
                  <Text style={styles.statusPill}>{postStatus(detail)}</Text>
                </View>
                {detail.photos.length > 0 && <View style={styles.gallery}>
                  {detail.photos.map(photo => <View key={photo.imageId + ':' + photo.url}
                    style={[styles.galleryTile, detail.photos.length === 1 && styles.singleGalleryTile]}>
                    <PostPhoto photo={photo} postId={detail.postId} token={token} full />
                  </View>)}
                </View>}
                <View style={styles.detailCard}>
                  <Text style={styles.detailLabel}>{detail.type === 'found' ? 'Nơi nhặt' : 'Nơi có thể làm mất'}</Text>
                  <Text style={styles.text}>{displayLocation(detail.areaId, detail.publicLocationLabel)}</Text>
                  <Text style={styles.detailLabel}>{detail.type === 'found' ? 'Thời gian nhặt' : detail.occurredUntil ? 'Khoảng thời gian bị mất' : 'Thời gian bị mất'}</Text>
                  <Text style={styles.text}>{foundTimeLabel(detail.occurredAt)}
                    {detail.occurredUntil ? ` – ${foundTimeLabel(detail.occurredUntil)}` : ''}</Text>
                  {!!(detail.privateNote?.trim() || detail.description?.trim()) && <View style={styles.description}>
                    <Text style={styles.count}>{detail.privateNote?.trim() ? 'Mô tả' : 'Mô tả bài viết'}</Text>
                    {detail.privateNote?.trim() ? <>
                      <Text style={styles.muted}>Không hiển thị công khai</Text>
                      <Text style={styles.text}>{detail.privateNote}</Text>
                    </> : <Text style={styles.text}>{detail.description?.trim()}</Text>}
                  </View>}
                </View>
                {detail.privateNote?.trim() && detail.description?.trim() && <View style={styles.detailCard}>
                  <Text style={styles.detailLabel}>Mô tả bài viết</Text>
                  <Text style={styles.text}>{detail.description}</Text>
                </View>}
                {detail.type === 'found' && <Button title="Sửa câu hỏi xác minh" onPress={() => setEditingQuestions(true)} />}
              </View>
              {detail.status === 'open' && detail.lostSearchExpiresAt && <>
                <Text style={styles.muted}>Hạn tìm · {foundTimeLabel(detail.lostSearchExpiresAt)}</Text>
                {lostExpired(detail) && detail.visibility === 'visible' && <>
                  <Button title="Tìm tiếp" disabled={renewal === 'pending'} onPress={() => renew(detail)} />
                  <Text style={styles.muted}>Mở lại tìm kiếm thêm 14 ngày.</Text>
                </>}
                {renewal === 'done' && <Text accessibilityLiveRegion="polite">Đã gia hạn 14 ngày.</Text>}
                {renewal === 'failed' && <Text accessibilityRole="alert">Chưa gia hạn được. Hãy thử lại.</Text>}
              </>}
              {detail.type === 'lost' && detail.status === 'open' && detail.visibility === 'visible' && !lostExpired(detail) &&
                <View onLayout={event => {
                  if (!focusSuggestions || focusedSuggestions.current) return;
                  focusedSuggestions.current = true;
                  const { y } = event.nativeEvent.layout;
                  requestAnimationFrame(() => detailRef.current?.scrollToOffset({ offset: y, animated: false }));
                }}>
                  <MatchSuggestionsPanel key={detail.postId} token={token} postId={detail.postId} onLogin={onLogin}
                    removals={suggestionRemovals} onDismissed={onDismissed} onRestored={onRestored}
                    onCloseNotice={onCloseNotice}
                    onOpen={id => onOpenSuggestedPost(id, detail.postId)} />
                </View>}
              {(detail.returnActions?.canClose || detail.returnActions?.canReopen || detail.returnActions?.activeReturnRequestId) && <Pressable accessibilityRole="button" accessibilityLabel="Đóng bài và trao trả"
                onPress={() => setReturnTarget(detail.postId)}
                style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
                <Text style={styles.actionText}>{detail.returnActions?.canClose ? 'Đóng bài'
                  : detail.returnActions?.canReopen ? 'Mở lại bài' : 'Đóng bài và trao trả'}</Text>
              </Pressable>}
              {detail.type === 'found' && <Text accessibilityRole="header" style={styles.title}>Lịch sử tương tác</Text>}
            </>}
            ListEmptyComponent={detail.type !== 'found' ? undefined : history.busy === 'initial' ? <Loading /> : history.error?.mode === 'initial'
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
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowTitle: { flexShrink: 1 },
  badge: { color: conversationColors.accent, backgroundColor: conversationColors.selected,
    minWidth: 21, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 12, fontWeight: '600', fontSize: 12, textAlign: 'center' },
  chevron: { alignSelf: 'center', width: 8, height: 8, borderRightWidth: 2, borderTopWidth: 2,
    borderColor: colors.accent, transform: [{ rotate: '45deg' }] },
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
