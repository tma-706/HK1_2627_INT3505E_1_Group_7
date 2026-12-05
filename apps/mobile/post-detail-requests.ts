export function readWithTimeout<T>(read: (signal: AbortSignal) => Promise<T>, receive: (value: T) => void, fail: () => void,
  timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    fail();
  }, timeoutMs);
  void read(controller.signal).then(value => {
    if (!controller.signal.aborted) receive(value);
  }).catch(() => {
    if (!controller.signal.aborted) fail();
  }).finally(() => clearTimeout(timer));

  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}
