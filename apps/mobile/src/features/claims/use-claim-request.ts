import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { withRequestTimeout } from './request-timeout';

export function useRead<T>(read: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, read).then(result => {
      if (active) setValue(result);
    }).catch((failure: Error) => {
      if (!active) return;
      setError(failure);
      setValue(undefined);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, read, revision]);
  return {
    value, error, loading,
    refresh: () => { setLoading(true); setError(undefined); setRevision(value => value + 1); },
    replace: (next: T) => setValue(() => next),
    clear: () => setValue(undefined),
  };
}

export function useWrite() {
  const pendingRequest = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pendingRequest.current?.abort();
      pendingRequest.current = null;
    };
  }, []);
  function write<T>(run: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void, fail: (error: unknown) => void) {
    if (!mounted.current || pendingRequest.current) return;
    const controller = new AbortController();
    pendingRequest.current = controller;
    setPending(true);
    void withRequestTimeout(controller, 20_000, run).then(result => {
      if (pendingRequest.current === controller) receive(result);
    }, error => {
      if (pendingRequest.current === controller) fail(error);
    }).finally(() => {
      if (pendingRequest.current !== controller) return;
      pendingRequest.current = null;
      setPending(false);
    });
  }
  return { write, pending };
}
