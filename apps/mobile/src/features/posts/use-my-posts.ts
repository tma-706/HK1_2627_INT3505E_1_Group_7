import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, type FlatList } from 'react-native';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { listMatchSuggestions } from '../matching/matching-api';
import {
  getMyPost, listMyPostHistory, listMyPosts, MyPostsError, renewLostSearch, type HistoryEvent, type MyPost, type PostType,
} from './my-posts-api';

type Mode = 'initial' | 'refresh' | 'more';
export type Failure = { mode: Mode; status: number; cursor: string | null };
type Page<T> = { items: T[]; cursor: string | null; busy?: Mode; error?: Failure };
type Request = { controller: AbortController; deadline?: ReturnType<typeof setTimeout> };
const emptyPage = <T,>(): Page<T> => ({ items: [], cursor: null });

function mergeById<T>(current: T[], incoming: T[], key: (item: T) => string) {
  const seen = new Set(current.map(key));
  const combined = current.slice();
  for (const item of incoming) {
    const id = key(item);
    if (!seen.has(id)) { seen.add(id); combined.push(item); }
  }
  return combined;
}

export function lostExpired(post: MyPost) {
  return post.status === 'open' && !!post.lostSearchExpiresAt && +new Date(post.lostSearchExpiresAt) <= Date.now();
}

export function useMyPosts({ token, onBack, onLogin, initialType = 'lost', initialPostId,
  initialEditQuestions = false, focusSuggestions }: {
  token: string; onBack: () => void; onLogin: () => void; initialType?: PostType;
  initialPostId?: string; initialEditQuestions?: boolean; focusSuggestions?: boolean;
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

  function onQuestionDenied(status: number) {
    if (status === 401) {
      setQuestionLoginTarget(detail?.postId);
      closeAccess(status);
    } else {
      cancel();
      denyDetail(status);
    }
  }

  function restoreScroll() {
    if (!context.current.post && restoreOffset.current !== undefined) {
      listRef.current?.scrollToOffset({ offset: restoreOffset.current, animated: false });
      restoreOffset.current = undefined;
    }
  }

  function rememberScroll(y: number) {
    if (!context.current.post && restoreOffset.current === undefined) offset.current = y;
  }

  return {
    type, selected, terminal, back, selectTab, openDetail, detail, detailError, renewal, renew,
    list, listRef, suggestionCounts, viewabilityConfig, onViewableItemsChanged, loadList, retryList,
    history, loadHistory, retryHistory, restoreScroll, rememberScroll,
    editingQuestions, setEditingQuestions, questionLoginTarget, onQuestionDenied, returnTarget, setReturnTarget,
    onReturnLogin() { setReturnTarget(undefined); closeAccess(401); },
  };
}
