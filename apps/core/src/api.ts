import { setTimeout as delay } from 'node:timers/promises';
import Fastify from 'fastify';
import pg, { type PoolConfig } from 'pg';
import { loadOutboxKey } from './modules/identity/credentials.js';
import { registerIdentityRoutes } from './modules/identity/routes.js';
import { registerPasswordResetPage } from './modules/identity/reset-page.js';
import { registerGoogleRoutes } from './modules/identity/google-routes.js';
import { createGoogleIdentity, googleTokenVerifier } from './modules/identity/google.js';
import { createIdentityService } from './modules/identity/service.js';
import { createMediaStorage, mediaStorageEnabled } from './modules/media/storage.js';
import { registerSupabaseMedia } from './modules/media/supabase-routes.js';
import { startImageWorker } from './application/workers/image-worker.js';
import { registerMyPosts } from './modules/posts/my-posts.js';
import { registerPostReturns } from './modules/posts/post-return-routes.js';
import { registerPosts } from './modules/posts/feed.js';
import { registerPublicShare } from './modules/posts/public-share.js';
import { registerPostDrafts } from './modules/posts/drafts.js';
import { registerVerificationRoutes } from './modules/posts/verification-routes.js';
import { registerDraftUploads, draftPhotoHandlers } from './modules/posts/draft-images.js';
import { registerPublicPostPhotos } from './modules/posts/post-photos.js';
import { registerAvatarUploads, registerPublicAvatars } from './modules/profile/media.js';
import { registerProfile } from './modules/profile/routes.js';
import { registerClaimRoutes } from './modules/claims/claim-routes.js';
import { deliverReturnReminders } from './modules/conversations/message-notifications.js';
import { registerConversationRoutes } from './modules/conversations/conversation-routes.js';
import { registerDocumentRoutes } from './modules/documents/routes.js';
import { startDocumentTasks } from './application/workers/document-workers.js';
import { registerMatchingRoutes } from './modules/matching/routes.js';
import { registerDismissalRoutes } from './modules/posts/dismissal-routes.js';
import { createSemanticWorker } from './modules/matching/semantic-worker.js';
import { configuredSemanticMatcher } from './modules/matching/siglip.js';
import { itemCategories } from '@lost-found/post-rules/categories';

const semanticMatcher = configuredSemanticMatcher();
const documentMatchingEnabled = Boolean(process.env.LF_MATCHING_SERVICE_URL);
const documentProcessingEnabled = Boolean(process.env.LF_DOCUMENT_SERVICE_URL);

const cursorSecret = process.env.LF_CURSOR_SECRET;
if (!cursorSecret) throw new Error('LF_CURSOR_SECRET is required');

const port = Number(process.env.PORT ?? 4010);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const identityPassword = process.env.LF_IDENTITY_DB_PASSWORD;
const identityUser = process.env.LF_IDENTITY_DB_USER;
const ca = process.env.LF_PG_TLS_CA_PEM;
if (process.env.RENDER === 'true' && (!ca || !identityPassword || !identityUser || !process.env.PGHOST ||
  !process.env.PGDATABASE || !process.env.PGUSER || !process.env.PGPASSWORD || identityUser === process.env.PGUSER)) {
  throw new Error('Render requires PostgreSQL TLS and distinct reader and identity credentials');
}

function poolConfig(statementTimeout: number, queryTimeout: number): PoolConfig {
  const local = { connectionTimeoutMillis: 1500, query_timeout: queryTimeout };
  if (!ca) return { ...local, statement_timeout: statementTimeout };
  return {
    connectionTimeoutMillis: 3000, query_timeout: queryTimeout, max: 4,
    ssl: { ca, rejectUnauthorized: true },
    // Session poolers can ignore startup parameters.
    onConnect: client => client.query('SELECT set_config($1, $2, false)', ['statement_timeout', String(statementTimeout)]),
  };
}

const app = Fastify({
  logger: { serializers: { req: req => ({ method: req.method }) } },
  ajv: { customOptions: { coerceTypes: true } },
});
const db = new pg.Pool(poolConfig(1800, 2000));
db.on('error', () => app.log.error('Idle PostgreSQL connection failed'));
app.addHook('onClose', async () => db.end());

const identityDb = identityPassword ? new pg.Pool({
  ...poolConfig(2300, 2500),
  user: identityUser ?? 'core_identity', password: identityPassword,
}) : undefined;

const identity = identityDb && createIdentityService(identityDb, loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY));
const origin = new URL(process.env.LF_PUBLIC_GATEWAY_ORIGIN ?? process.env.RENDER_EXTERNAL_URL ?? 'https://127.0.0.1');
if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('Invalid public gateway origin');
const media = mediaStorageEnabled() ? createMediaStorage(false, origin.origin) : undefined;
const imageWorkerEnabled = process.env.LF_IMAGE_WORKER_ENABLED === '1';
const imageWorkerUser = process.env.LF_IMAGE_WORKER_DB_USER;
const imageWorkerPassword = process.env.LF_IMAGE_WORKER_DB_PASSWORD;
if (imageWorkerEnabled && (!media || !identityDb || !imageWorkerUser || !imageWorkerPassword ||
  imageWorkerUser === (identityUser ?? 'core_identity') || imageWorkerUser === process.env.PGUSER)) {
  throw new Error('The image worker requires private storage and distinct PostgreSQL credentials');
}
const imageWorkerDb = imageWorkerEnabled ? new pg.Pool({
  ...poolConfig(2300, 2500),
  user: imageWorkerUser, password: imageWorkerPassword, max: 1,
}) : undefined;
if (imageWorkerDb) {
  const workerStorage = createMediaStorage(true, origin.origin);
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

if (identityDb && identity) {
  if (semanticMatcher) {
    const processMatch = createSemanticWorker(identityDb, semanticMatcher);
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
  const googleClientId = process.env.LF_GOOGLE_WEB_CLIENT_ID;
  const googleIdentity = googleClientId && createGoogleIdentity(identityDb,
    loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY), googleTokenVerifier(googleClientId));
  app.register(scope => registerGoogleRoutes(scope, googleIdentity || undefined));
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
  app.register(scope => registerIdentityRoutes(scope, identity));
  registerPasswordResetPage(app, process.env.LF_ANDROID_APP_LINK_CERT_SHA256);
  app.register(scope => registerProfile(scope, identity, origin.origin));
  app.register(scope => registerMyPosts(scope, identity, cursorSecret, origin.origin, media));
  app.register(scope => registerPostReturns(scope, identity));
  app.register(scope => registerPostDrafts(scope, identity, origin.origin, media));
  app.register(scope => registerVerificationRoutes(scope, identity));
  app.register(scope => registerClaimRoutes(scope, identity, cursorSecret, origin.origin, media));
  app.register(scope => registerConversationRoutes(scope, identity, cursorSecret));
  app.register(scope => registerDismissalRoutes(scope, identity));
  app.register(scope => registerMatchingRoutes(scope, identity, documentMatchingEnabled, semanticMatcher));
}

if (media) {
  app.addHook('onClose', async () => { media.close(); });
}
if (media && identity) {
  if (media.kind === 'supabase') app.register(scope => registerSupabaseMedia(scope, media));
  app.register(scope => registerAvatarUploads(scope, identity, media, draftPhotoHandlers(identity, media)));
  app.register(scope => registerDraftUploads(scope, identity, media));
  app.register(scope => registerDocumentRoutes(scope, identity, media, documentProcessingEnabled));
  registerPublicAvatars(app, db, media);
}
registerPublicPostPhotos(app, db, media);
app.get('/api/v1/item-categories', async () => ({ items: itemCategories.map(item => ({
  ...item, matchingEnabled: item.strategy === 'document_fuzzy' ? documentMatchingEnabled : Boolean(semanticMatcher),
})) }));

app.get('/ready', async (_request, reply) => {
  try {
    await Promise.all([
      db.query('SELECT 1 FROM public.posts LIMIT 1'),
      identityDb?.query(`SELECT EXISTS (SELECT FROM public.identity_sessions),
        EXISTS (SELECT ownership_confirmed_at FROM public.claim_conversations),
        EXISTS (SELECT suggested_found_post_id FROM public.notifications),
        EXISTS (SELECT lost_renewed_until FROM public.posts),
        has_table_privilege(current_user, 'public.notifications', 'INSERT')
          AND has_function_privilege(current_user, 'public.deliver_return_reminders()', 'EXECUTE') AS compatible`)
        .then(result => {
          if (!result.rows[0].compatible) throw new Error('Database workflow permissions missing');
        }),
      media?.ready(),
      imageWorkerDb?.query(`SELECT EXISTS (SELECT cleaned_at FROM public.profile_uploads),
        EXISTS (SELECT cleaned_at FROM public.draft_photo_uploads)`),
    ]);
    return { status: 'ready' };
  } catch {
    return reply.code(503).send({ status: 'unavailable' });
  }
});
registerPosts(app, db, cursorSecret, origin.origin, identity);
registerPublicShare(app);

process.once('SIGTERM', () => void app.close());
process.once('SIGINT', () => void app.close());
await app.listen({ host: process.env.LF_HTTP_HOST ?? '0.0.0.0', port });
