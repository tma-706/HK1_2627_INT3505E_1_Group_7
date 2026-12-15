import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { PostStorage } from '../../modules/posts/post-photos.js';
import { configuredDocumentMatcher, configuredDocumentProcessor } from '../../modules/documents/providers.js';
import { createDocumentWorker } from '../../modules/documents/worker.js';
import { createMatchingWorker } from '../../modules/matching/worker.js';

/** Independent lanes: slow OCR cannot block avatar/email processing or lightweight matching. */
export function startDocumentTasks(db: Pool, storage: PostStorage, logger: Pick<Console, 'error'>) {
  const processor = configuredDocumentProcessor(), matcher = configuredDocumentMatcher();
  const tasks = [...(processor ? [createDocumentWorker(db, storage, processor)] : []),
    ...(matcher ? [createMatchingWorker(db, matcher)] : [])];
  const controller = new AbortController();
  const running = tasks.map(async task => {
    while (!controller.signal.aborted) {
      let idle = true;
      try { idle = (await task()) === 'idle'; } catch { logger.error('Document background operation failed'); }
      if (idle && !controller.signal.aborted) {
        try { await delay(1000, undefined, { signal: controller.signal }); } catch { /* stopping */ }
      }
    }
  });
  return { async stop() { controller.abort(); await Promise.all(running); } };
}
