import { useEffect, useRef, useState } from 'react';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { listMatchSuggestions, MatchingError, setFoundPostDismissed, type MatchSuggestions } from './matching-api';
import type { SuggestionRemoval } from './use-suggestion-removals';

type SuggestionView = { state: MatchSuggestions['state']; items: MatchSuggestions['items'][number][] };
type Result = { data: SuggestionView } | { status?: number };

export function useMatchSuggestions(token: string, postId: string, onLogin: () => void,
  onDismissed: (removal: SuggestionRemoval) => void, onRestored: (foundPostId: string) => void) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const changing = useRef(false);
  const [error, setError] = useState<string>();

  useEffect(() => readWithTimeout<Result>(async signal => {
    try {
      return { data: await listMatchSuggestions(token, postId, signal) };
    } catch (error) {
      if (error instanceof MatchingError) return { status: error.status };
      throw error;
    }
  }, setResult, () => setResult({}), 25_000), [token, postId, attempt]);

  const suggestions = result && 'data' in result ? result.data : undefined;
  useEffect(() => {
    if (suggestions?.state !== 'processing') return;
    const timer = setTimeout(() => setAttempt(value => value + 1), 4000);
    return () => clearTimeout(timer);
  }, [suggestions]);

  function retry() {
    setResult(undefined);
    setAttempt(value => value + 1);
  }

  async function changeDismissal(foundPostId: string, dismissed: boolean) {
    if (changing.current) return;
    changing.current = true;
    setPending(true);
    setError(undefined);
    try {
      await setFoundPostDismissed(token, foundPostId, dismissed);
      if (dismissed) {
        setResult(previous => previous && 'data' in previous
          ? { data: { ...previous.data, items: previous.data.items.filter(item => item.postId !== foundPostId) } }
          : previous);
        onDismissed({ lostPostId: postId, foundPostId });
      } else {
        onRestored(foundPostId);
      }
      setAttempt(value => value + 1);
    } catch (cause) {
      if (cause instanceof MatchingError && cause.status === 401) onLogin();
      else setError(dismissed ? 'Chưa xoá được gợi ý. Hãy thử lại.' : 'Chưa hoàn tác được. Hãy thử lại.');
    } finally {
      changing.current = false;
      setPending(false);
    }
  }

  return { result, suggestions, pending, error, clearError: () => setError(undefined), retry, changeDismissal };
}
