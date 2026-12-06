import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import { createEmailWorker, resendSender } from './email-jobs.js';
import { normalizeEmail } from './service.js';

export function configureVerificationSender(env: NodeJS.ProcessEnv = process.env) {
  const apiKey = env.LF_RESEND_API_KEY;
  const from = env.LF_RESEND_FROM_EMAIL;
  if (!apiKey || !/^re_[A-Za-z0-9_-]+$/.test(apiKey) || !from || normalizeEmail(from) !== from) {
    throw new Error('Set LF_RESEND_API_KEY and LF_RESEND_FROM_EMAIL for the verification email worker');
  }
  const link = new URL(env.LF_VERIFICATION_LINK_URL ?? 'campus-lost-found://verify-email');
  if (!['campus-lost-found:', 'https:'].includes(link.protocol) || link.username || link.password
    || link.search || link.hash) {
    throw new Error('Invalid Identity verification link URL');
  }
  return resendSender(apiKey, from, link);
}

export function startVerificationEmailWorker(
  db: Pool, outboxKey: Buffer, send: ReturnType<typeof resendSender>, logger: Pick<Console, 'info' | 'error'>,
) {
  const worker = createEmailWorker(db, outboxKey, send);
  const controller = new AbortController();

  async function run() {
    while (!controller.signal.aborted) {
      let waitMs = 500;
      try {
        const result = await worker.processNext();
        if (result !== 'idle') logger.info(`Verification email worker: ${result}`);
      } catch {
        logger.error('Verification email worker could not process a job');
        waitMs = 1500;
      }
      try {
        await delay(waitMs, undefined, { signal: controller.signal });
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
