import { useCallback, useEffect, useState } from 'react';
import type { LocalSession } from './identity-api';
import { clearStagingSession, restoreStagingSession } from './staging-session';

export function useIdentitySession() {
  const [session, setSession] = useState<LocalSession>();
  const [startup, setStartup] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    if (startup !== 'loading') return;
    let cancelled = false;
    void (async () => {
      try {
        const saved = await restoreStagingSession();
        if (cancelled) return;
        setSession(saved);
        setStartup('ready');
      } catch {
        if (!cancelled) setStartup('failed');
      }
    })();
    return () => { cancelled = true; };
  }, [startup]);

  const dropSession = useCallback(() => {
    void clearStagingSession().catch(() => undefined);
    setSession(undefined);
  }, []);

  return { session, setSession, dropSession, startup, retryStartup: () => setStartup('loading') };
}

export function useSessionExpiry(expiresAt: string | undefined, onExpire: () => void) {
  useEffect(() => {
    if (!expiresAt) return;
    const deadline = Date.parse(expiresAt);
    let expiryTimer: ReturnType<typeof setTimeout>;
    function scheduleExpiry() {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        onExpire();
      }
      else expiryTimer = setTimeout(scheduleExpiry, Math.min(remainingMs, 2_147_483_647));
    }
    scheduleExpiry();
    return () => clearTimeout(expiryTimer);
  }, [expiresAt, onExpire]);
}
