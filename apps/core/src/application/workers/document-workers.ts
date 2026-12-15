import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { PostStorage } from '../../modules/posts/post-photos.js';
import { configuredDocumentMatcher, configuredDocumentProcessor } from '../../modules/documents/providers.js';
import { createDocumentWorker } from '../../modules/documents/worker.js';
import { createMatchingWorker } from '../../modules/matching/worker.js';
import { reportDocumentFailure } from '../../modules/documents/diagnostics.js';

/** Independent lanes: slow OCR cannot block avatar/email processing or lightweight matching. */
export function startDocumentTasks(db: Pool, storage: PostStorage, logger: Pick<Console, 'error'>) {
  const processor = configuredDocumentProcessor(), matcher = configuredDocumentMatcher();
  const tasks = [...(processor ? [{ worker: 'processing' as const, run: createDocumentWorker(db, storage, processor) }] : []),
    ...(matcher ? [{ worker: 'matching' as const, run: createMatchingWorker(db, matcher, logger) }] : [])];
  const controller = new AbortController();
  const running = tasks.map(async task => {
    while (!controller.signal.aborted) {
      let idle = true;
      try { idle = (await task.run()) === 'idle'; }
      catch (error) { reportDocumentFailure(logger, { worker: task.worker, step: 'worker_loop' }, error); }
      if (idle && !controller.signal.aborted) {
        try { await delay(1000, undefined, { signal: controller.signal }); } catch { /* stopping */ }
      }
    }
  });
  return { async stop() { controller.abort(); await Promise.all(running); } };
}
