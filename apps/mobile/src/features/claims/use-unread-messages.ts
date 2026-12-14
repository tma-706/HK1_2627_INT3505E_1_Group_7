import { loadUnreadMessages, subscribeMessageReads, type CachedCount, type UnreadMessages } from './message-read-state';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';

export function useUnreadMessages(accountId?: string, token?: string) {
  const [messageCounts, setMessageCounts] = useState<{ accountId: string; counts: UnreadMessages }>();
  const unreadMessages = messageCounts && messageCounts.accountId === accountId ? messageCounts.counts : undefined;
  useEffect(() => {
    if (!accountId || !token) return;
    const cache = new Map<string, CachedCount>();
    let request: AbortController | undefined;
    function refresh() {
      if (AppState.currentState !== 'active' || !accountId || !token) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const deadline = setTimeout(() => controller.abort(), gatewayReadTimeoutMs);
      void loadUnreadMessages(accountId, token, controller.signal, cache).then(counts => {
        if (!controller.signal.aborted) setMessageCounts({ accountId, counts });
      }).catch(() => {}).finally(() => clearTimeout(deadline));
    }
    refresh();
    const timer = setInterval(refresh, 25_000);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const unsubscribe = subscribeMessageReads(refresh);
    return () => { request?.abort(); clearInterval(timer); foreground.remove(); unsubscribe(); };
  }, [accountId, token]);
  return unreadMessages;
}
