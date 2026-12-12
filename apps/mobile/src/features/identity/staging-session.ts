import { requireNativeModule } from 'expo';
import { gatewayOrigin } from '../../shared/api/gateway';
import { isSession, type LocalSession } from './identity-api';

type SessionStorage = {
  read: () => Promise<string | null>;
  write: (payload: string) => Promise<void>;
  clear: () => Promise<void>;
};

let pendingWrite = Promise.resolve();

function writeInOrder(update: () => Promise<void>) {
  const write = pendingWrite.then(update);
  pendingWrite = write.catch(() => undefined);
  return write;
}

function storage() {
  return requireNativeModule<SessionStorage>('StagingSessionModule');
}

export async function restoreStagingSession() {
  const saved = await storage().read();
  if (!saved) return undefined;
  const record = JSON.parse(saved) as { origin?: string; session?: unknown };
  if (record.origin === gatewayOrigin && isSession(record.session)) return record.session;
  await clearStagingSession();
}

export function saveStagingSession(session: LocalSession, signal: AbortSignal) {
  return writeInOrder(async () => {
    if (signal.aborted) return;
    await storage().write(JSON.stringify({ origin: gatewayOrigin, session }));
    if (signal.aborted) await storage().clear();
  });
}

export function clearStagingSession() {
  return writeInOrder(() => storage().clear());
}
