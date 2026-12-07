export function readWithTimeout<T>(read: (signal: AbortSignal) => Promise<T>, receive: (value: T) => void, fail: () => void) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    fail();
  }, 12_000);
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
