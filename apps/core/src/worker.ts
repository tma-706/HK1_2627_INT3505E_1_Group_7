import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { loadOutboxKey } from './modules/identity/credentials.js';
import { createEmailWorker, identitySender, resendDelivery } from './modules/identity/email-jobs.js';
import { normalizeEmail } from './modules/identity/service.js';
import { createMediaStorage } from './modules/media/storage.js';
import { createAvatarCleanup, createAvatarWorker, createPasswordChangeMailer } from './modules/profile/worker.js';
import { deliverClaimNotifications, deliverMessageNotifications, deliverReturnReminders } from './modules/conversations/message-notifications.js';
import { createDraftImageWorker } from './modules/posts/draft-image-worker.js';
import { startDocumentTasks } from './modules/documents/background.js';

const key = loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY);
const resendApiKey = process.env.LF_RESEND_API_KEY;
const resendFrom = process.env.LF_RESEND_FROM_EMAIL;
if ((resendApiKey || resendFrom)
  && (!resendApiKey || !/^re_[A-Za-z0-9_-]+$/.test(resendApiKey)
    || !resendFrom || normalizeEmail(resendFrom) !== resendFrom)) {
  throw new Error('Set LF_RESEND_API_KEY and a valid LF_RESEND_FROM_EMAIL together');
}
const linkUrl = new URL(process.env.LF_VERIFICATION_LINK_URL ?? 'campus-lost-found://verify-email');
const resetUrl = new URL(process.env.LF_PASSWORD_RESET_LINK_URL ?? 'campus-lost-found://reset-password');
if ([linkUrl, resetUrl].some(url => !['campus-lost-found:', 'https:'].includes(url.protocol)
    || url.username || url.password || url.search || url.hash) || linkUrl.href === resetUrl.href) {
  throw new Error('Invalid Identity link URL configuration');
}

const db = new pg.Pool({ connectionTimeoutMillis: 1500, query_timeout: 2500, statement_timeout: 2300 });
db.on('error', () => console.error('Idle email worker database connection failed'));
const deliver = resendApiKey && resendFrom ? resendDelivery(resendApiKey, resendFrom) : undefined;
const emailTasks = deliver ? [
  createEmailWorker(db, key, identitySender(deliver, linkUrl)).processNext,
  createEmailWorker(db, key, identitySender(deliver, resetUrl, 'passwordReset'), undefined, 'passwordReset').processNext,
  createPasswordChangeMailer(db, deliver),
] : [];
if (!deliver) console.info('Email delivery is disabled because Resend is not configured');
const avatarStorage = process.env.LF_S3_ENDPOINT ? createMediaStorage(true) : undefined;
const processAvatar = avatarStorage && createAvatarWorker(db, avatarStorage);
const processDraftImage = avatarStorage && createDraftImageWorker(db, avatarStorage);
const cleanupAvatar = avatarStorage && createAvatarCleanup(db, avatarStorage, Number(process.env.LF_AVATAR_RETENTION_HOURS ?? 24));
let stopping = false;
const documentTasks = avatarStorage && startDocumentTasks(db, avatarStorage, console);
process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

try {
  while (!stopping) {
    try {
      const outcomes = await Promise.allSettled([...emailTasks.map(run => run()),
        deliverClaimNotifications(db), deliverMessageNotifications(db), deliverReturnReminders(db),
        ...(processAvatar ? [processAvatar()] : []), ...(cleanupAvatar ? [cleanupAvatar()] : []),
        ...(processDraftImage ? [processDraftImage()] : [])]);
      for (const result of outcomes) {
        if (result.status === 'rejected') console.error('Worker could not process a job');
        else if (result.value !== 'idle') console.info(`Worker job: ${result.value}`);
      }
      if (outcomes.some(result => result.status === 'rejected')) await delay(1500);
      else if (outcomes.every(result => result.status === 'fulfilled' && result.value === 'idle')) await delay(500);
    } catch {
      console.error('Identity email worker could not process a job');
      await delay(1500);
    }
  }
} finally {
  await documentTasks?.stop();
  avatarStorage?.close();
  await db.end();
}
