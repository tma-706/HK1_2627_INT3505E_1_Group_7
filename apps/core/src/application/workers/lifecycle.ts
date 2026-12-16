import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createMediaStorage } from '../../modules/media/storage.js';
import { createSemanticWorker } from '../../modules/matching/semantic-worker.js';
import type { SemanticMatcher } from '../../modules/matching/semantic-suggestions.js';
import type { MatchingStorage } from '../../modules/matching/matching-context.js';
import { deliverReturnReminders } from '../../modules/conversations/message-notifications.js';
import { startImageWorker } from './image-worker.js';
import { startDocumentTasks } from './document-workers.js';

export function registerImageWorkers(app: FastifyInstance, imageWorkerDb: Pool, origin: string) {
  const workerStorage = createMediaStorage(true, origin);
  let imageWorker: ReturnType<typeof startImageWorker> | undefined;
  let documentTasks: ReturnType<typeof startDocumentTasks> | undefined;
  imageWorkerDb.on('error', () => app.log.error('Idle image worker PostgreSQL connection failed'));
  app.addHook('onReady', async () => {
    imageWorker = startImageWorker(imageWorkerDb, workerStorage, app.log,
      Number(process.env.LF_AVATAR_RETENTION_HOURS ?? 24));
    documentTasks = startDocumentTasks(imageWorkerDb, workerStorage, app.log);
  });
  app.addHook('onClose', async () => {
    await Promise.all([imageWorker?.stop(), documentTasks?.stop()]);
    workerStorage.close();
    await imageWorkerDb.end();
  });
}

export function registerSemanticWorker(app: FastifyInstance, identityDb: Pool, semanticMatcher: SemanticMatcher, storage?: MatchingStorage) {
  const processMatch = createSemanticWorker(identityDb, semanticMatcher, storage);
  const controller = new AbortController();
  let running: Promise<void>;
  app.addHook('onReady', async () => {
    running = (async () => {
      while (!controller.signal.aborted) {
        let idle = true;
        try {
          const result = await processMatch();
          idle = result === 'idle';
          if (result === 'failed') app.log.error('Semantic matching job exhausted its retries');
        } catch { app.log.error('Semantic matching worker could not process a job'); }
        if (idle && !controller.signal.aborted) {
          await delay(1000, undefined, { signal: controller.signal }).catch(() => {});
        }
      }
    })();
  });
  app.addHook('onClose', async () => { controller.abort(); await running; });
}

export function registerMaintenance(app: FastifyInstance, identityDb: Pool,
  identity: { prunePasswordSessions(): Promise<void> }, googleIdentity?: { cleanup(): Promise<unknown> }) {
  const checkReminders = () => deliverReturnReminders(identityDb).catch(() => app.log.error('Return reminders failed'));
  app.addHook('onReady', async () => { await checkReminders(); });
  const identityCleanup = setInterval(() => {
    void checkReminders();
    void identity.prunePasswordSessions().catch(() => app.log.error('Identity session cleanup did not complete'));
    if (googleIdentity) void googleIdentity.cleanup().catch(() => app.log.error('Google Identity cleanup did not complete'));
  }, 60_000).unref();
  identityDb.on('error', () => app.log.error('Idle Identity database connection failed'));
  app.addHook('onClose', async () => {
    clearInterval(identityCleanup);
    await identityDb.end();
  });
}
