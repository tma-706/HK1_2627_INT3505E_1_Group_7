import Fastify from 'fastify';
import pg from 'pg';
import { loadOutboxKey } from './modules/identity/credentials.js';
import { registerIdentityRoutes } from './modules/identity/routes.js';
import { createIdentityService } from './modules/identity/service.js';
import { registerMedia } from './modules/media/routes.js';
import { createMediaStorage } from './modules/media/storage.js';
import { registerMyPosts } from './modules/posts/my-posts.js';
import { registerPosts } from './modules/posts/feed.js';
import { registerPublicShare } from './modules/posts/public-share.js';
import { registerPostDrafts } from './modules/posts/drafts.js';
import { registerVerificationRoutes } from './modules/posts/verification-routes.js';
import { registerDraftUploads, draftPhotoHandlers } from './modules/posts/draft-images.js';
import { registerPublicPostPhotos } from './modules/posts/post-photos.js';
import { registerAvatarUploads, registerPublicAvatars } from './modules/profile/media.js';
import { registerProfile } from './modules/profile/routes.js';

const cursorSecret = process.env.LF_CURSOR_SECRET;
if (!cursorSecret) throw new Error('LF_CURSOR_SECRET is required');

const app = Fastify({
  logger: { serializers: { req: req => ({ method: req.method }) } },
  ajv: { customOptions: { coerceTypes: true } },
});
const db = new pg.Pool({ connectionTimeoutMillis: 1500, query_timeout: 2000, statement_timeout: 1800 });
db.on('error', () => app.log.error('Idle PostgreSQL connection failed'));
app.addHook('onClose', async () => db.end());

const identityPassword = process.env.LF_IDENTITY_DB_PASSWORD;
const identityDb = identityPassword ? new pg.Pool({
  user: 'core_identity', password: identityPassword,
  connectionTimeoutMillis: 1500, query_timeout: 2500, statement_timeout: 2300,
}) : undefined;

const identity = identityDb && createIdentityService(identityDb, loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY));
const origin = new URL(process.env.LF_PUBLIC_GATEWAY_ORIGIN ?? 'https://127.0.0.1');
if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('Invalid public gateway origin');
const media = process.env.LF_S3_ENDPOINT ? createMediaStorage() : undefined;

if (identityDb && identity) {
  const identityCleanup = setInterval(() => {
    void identity.prunePasswordSessions().catch(() => app.log.error('Identity session cleanup did not complete'));
  }, 60_000).unref();
  identityDb.on('error', () => app.log.error('Idle Identity database connection failed'));
  app.addHook('onClose', async () => {
    clearInterval(identityCleanup);
    await identityDb.end();
  });
  app.register(scope => registerIdentityRoutes(scope, identity));
  app.register(scope => registerProfile(scope, identity, origin.origin, cursorSecret));
  app.register(scope => registerMyPosts(scope, identity, cursorSecret, origin.origin, media));
  app.register(scope => registerPostDrafts(scope, identity, origin.origin, media));
  app.register(scope => registerVerificationRoutes(scope, identity, undefined, media));
}

const mediaDb = media && process.env.LF_MEDIA_LEGACY_FIXTURES === '1' && new pg.Pool({
  connectionTimeoutMillis: 1500, query_timeout: 2000, statement_timeout: 1800,
  user: 'core_media', password: process.env.LF_MEDIA_DB_PASSWORD,
});
if (media) {
  app.addHook('onClose', async () => { media.close(); });
}
if (media && mediaDb) {
  mediaDb.on('error', () => app.log.error('Idle media PostgreSQL connection failed'));
  app.addHook('onClose', async () => {
    await mediaDb.end();
  });
  app.register(scope => registerMedia(scope, mediaDb, media));
} else if (media && identity) {
  app.register(scope => registerAvatarUploads(scope, identity, media, draftPhotoHandlers(identity, media)));
  app.register(scope => registerDraftUploads(scope, identity, media));
  registerPublicAvatars(app, db, media);
}
registerPublicPostPhotos(app, db, media);

app.get('/ready', async (_request, reply) => {
  try {
    await Promise.all([
      db.query('SELECT 1 FROM public.posts LIMIT 1'),
      identityDb?.query('SELECT 1 FROM public.identity_sessions LIMIT 1'),
      mediaDb ? mediaDb.query('SELECT 1 FROM public.media_uploads LIMIT 1') : undefined,
      media?.ready(),
    ]);
    return { status: 'ready' };
  } catch {
    return reply.code(503).send({ status: 'unavailable' });
  }
});
registerPosts(app, db, cursorSecret, origin.origin);
registerPublicShare(app);

process.once('SIGTERM', () => void app.close());
process.once('SIGINT', () => void app.close());
await app.listen({ host: process.env.LF_CORE_BIND_HOST ?? '0.0.0.0', port: 4010 });
