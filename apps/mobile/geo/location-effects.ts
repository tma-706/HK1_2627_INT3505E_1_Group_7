import type { Coordinates } from '../../core/src/modules/posts/campus-geo';

export const GPS_WAIT_MS = 5_000;
export const MAP_WAIT_MS = 8_000;

export type GpsSource = {
  requestPermission: () => Promise<boolean>;
  locate: (signal: AbortSignal) => Promise<Coordinates>;
};

export type CameraResult =
  | { kind: 'target'; point: Coordinates }
  | { kind: 'denied' | 'timeout' | 'outside' | 'failed' | 'cancelled' };

export async function findCameraTarget(
  gps: GpsSource,
  insideCampus: (point: Coordinates) => boolean,
  signal: AbortSignal,
  waitMs = GPS_WAIT_MS,
): Promise<CameraResult> {
  if (signal.aborted) return { kind: 'cancelled' };
  const fix = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  const cancelled = new Promise<CameraResult>(resolve => {
    cancel = () => resolve({ kind: 'cancelled' });
    signal.addEventListener('abort', cancel, { once: true });
  });
  async function request(): Promise<CameraResult> {
    if (!await gps.requestPermission()) return { kind: 'denied' };
    if (signal.aborted) return { kind: 'cancelled' };
    const timeout = new Promise<CameraResult>(resolve => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), waitMs);
    });
    const location = gps.locate(fix.signal).then<CameraResult>(point =>
      insideCampus(point) ? { kind: 'target', point } : { kind: 'outside' });
    return Promise.race([timeout, location]);
  }
  try {
    return await Promise.race([request(), cancelled]);
  } catch {
    return { kind: 'failed' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    fix.abort();
  }
}
