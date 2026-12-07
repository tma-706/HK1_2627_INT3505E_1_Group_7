import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { PushProvider } from './expo.js';
import { createPushWorker } from './worker.js';

export function startPushWorker(db: Pool, provider: PushProvider, logger: Pick<Console, 'info' | 'error'>) {
  const processNext = createPushWorker(db, provider);
  const controller = new AbortController();
  async function run() {
    while (!controller.signal.aborted) {
      let wait = 500;
      try {
        const result = await processNext();
        if (result !== 'idle') logger.info(result);
      } catch {
        logger.error('Push worker could not process a job');
        wait = 1500;
      }
      try {
        await delay(wait, undefined, { signal: controller.signal });
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      }
    }
  }
  const running = run();
  return {
    async stop() {
      controller.abort();
      await running;
    },
  };
}
