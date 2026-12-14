import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import { createDraftImageWorker, createDraftUploadCleanup } from '../../modules/posts/draft-image-worker.js';
import type { AvatarStorage } from '../../modules/profile/media.js';
import { createAvatarCleanup, createAvatarWorker } from '../../modules/profile/worker.js';

export function startImageWorker(
  db: Pool, storage: AvatarStorage, logger: Pick<Console, 'error' | 'info'>, retentionHours = 24,
) {
  const draft = createDraftImageWorker(db, storage);
  const avatar = createAvatarWorker(db, storage);
  const avatarCleanup = createAvatarCleanup(db, storage, retentionHours);
  const draftCleanup = createDraftUploadCleanup(db, storage, retentionHours);
  const controller = new AbortController();
  const tasks = [
    { name: 'post photo', processNext: draft, idleDelay: 0, nextRun: 0 },
    { name: 'avatar', processNext: avatar, idleDelay: 0, nextRun: 0 },
    { name: 'avatar cleanup', processNext: avatarCleanup, idleDelay: 60_000, nextRun: 0 },
    { name: 'post photo cleanup', processNext: draftCleanup, idleDelay: 60_000, nextRun: 0 },
  ];

  async function run() {
    while (!controller.signal.aborted) {
      let active = false;
      let failed = false;
      for (const task of tasks) {
        if (controller.signal.aborted) return;
        if (Date.now() < task.nextRun) continue;
        try {
          const result = await task.processNext();
          if (result !== 'idle') {
            active = true;
            logger.info(`Image worker ${task.name}: ${result}`);
          } else {
            task.nextRun = Date.now() + task.idleDelay;
          }
        } catch {
          failed ||= task.idleDelay === 0;
          task.nextRun = Date.now() + task.idleDelay;
          logger.error(`Image worker could not process ${task.name}`);
        }
      }
      if (failed || !active) {
        try {
          await delay(failed ? 1500 : 500, undefined, { signal: controller.signal });
        } catch (error) {
          if (!controller.signal.aborted) throw error;
        }
      }
    }
  }

  const running = run();
  return {
    async stop() {
      // Drain the current job before the caller closes its database and storage.
      controller.abort();
      await running;
    },
  };
}
