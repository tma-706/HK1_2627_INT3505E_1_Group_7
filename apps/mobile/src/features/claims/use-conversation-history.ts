import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { LocalSession } from '../identity/identity-api';
import { ClaimChatError, getConversation, getConversationVerification, listMessages } from './claim-chat-api';
import { latestHistory, type History } from './conversation-history';
import { markConversationRead } from './message-read-state';
import { withRequestTimeout } from './request-timeout';

const refreshMs = 4_000;

export function useConversationHistory(session: LocalSession, conversationId: string) {
  const token = session.accessToken;
  const [history, setHistory] = useState<History>();
  const [readError, setReadError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [lastRead, setLastRead] = useState(0);
  const readVersion = useRef(0);
  const readRequest = useRef<AbortController | null>(null);
  const [verification, setVerification] = useState<Awaited<ReturnType<typeof getConversationVerification>>>();
  const [verificationError, setVerificationError] = useState(false);
  const retryPage = useRef<string | null>(null);

  const read = useCallback((cursor: string | null = null, silent = false) => {
    if (readRequest.current) return;
    const controller = new AbortController();
    const version = ++readVersion.current;
    readRequest.current = controller;
    if (cursor) setLoadingOlder(true);
    else if (!silent) setLoading(true);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, async signal => {
      const page = await listMessages(token, conversationId, cursor, signal);
      if (cursor) return { page };
      const conversation = await getConversation(token, conversationId, signal);
      const verification = await getConversationVerification(token, conversationId, signal)
        .then(value => ({ value }), (error: unknown) => {
          if (error instanceof ClaimChatError && [401, 403, 404].includes(error.status)) throw error;
          return { value: undefined };
        });
      return { page, conversation, verification };
    }).then(({ page, conversation, verification }) => {
      if (readRequest.current !== controller) return;
      retryPage.current = null;
      setReadError(undefined);
      if (conversation) {
        if (page.items[0] && AppState.currentState === 'active') markConversationRead(session.accountId, page.items[0]);
        setHistory(previous => latestHistory(previous, conversation, page));
        setVerification(verification?.value);
        setVerificationError(!verification?.value || verification.value.state === 'unavailable');
        setLastRead(version);
      } else {
        setHistory(previous => {
          if (!previous) return previous;
          const existing = new Set(previous.messages.map(message => message.messageId));
          return { ...previous, messages: [...previous.messages, ...page.items.filter(message => !existing.has(message.messageId))],
            olderCursor: page.nextCursor === cursor ? null : page.nextCursor };
        });
      }
    }).catch((error: Error) => {
      if (readRequest.current !== controller) return;
      const status = error instanceof ClaimChatError ? error.status : undefined;
      const denied = status === 401 || status === 403 || status === 404;
      retryPage.current = denied || status === 400 ? null : cursor;
      if (denied) {
        setHistory(undefined);
        setVerification(undefined);
        setVerificationError(false);
      }
      setReadError(error);
    }).finally(() => {
      if (readRequest.current !== controller) return;
      readRequest.current = null;
      setLoading(false);
      setLoadingOlder(false);
    });
  }, [token, conversationId, session.accountId]);

  useEffect(() => {
    read();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !retryPage.current) read(null, true);
    }, refreshMs);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active' && !retryPage.current) read(null, true);
    });
    return () => {
      clearInterval(timer);
      foreground.remove();
      readRequest.current?.abort();
      readRequest.current = null;
    };
  }, [read]);

  function reloadAfterDecision() {
    readRequest.current?.abort();
    readRequest.current = null;
    setLoadingOlder(false);
    read();
  }

  function loadOlder() {
    if (history?.olderCursor && !readError && !loading && !loadingOlder) read(history.olderCursor);
  }

  return {
    history, setHistory, loading, loadingOlder, readError, verification, verificationError, lastRead,
    read, reloadAfterDecision, loadOlder, retry: () => read(retryPage.current), currentVersion: () => readVersion.current,
  };
}
