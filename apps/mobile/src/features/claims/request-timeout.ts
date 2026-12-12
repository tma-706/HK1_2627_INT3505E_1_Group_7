export async function withRequestTimeout<T>(controller: AbortController, timeout: number,
  run: (signal: AbortSignal) => Promise<T>) {
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const value = await run(controller.signal);
    if (controller.signal.aborted) throw new Error('Yêu cầu đã dừng.');
    return value;
  } finally {
    clearTimeout(timer);
  }
}
