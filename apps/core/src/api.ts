import Fastify from 'fastify';
import pg, { type PoolConfig } from 'pg';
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
import { registerClaimConversationRoutes } from './modules/claims/claim-conversation-routes.js';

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
  app.register(scope => registerClaimConversationRoutes(scope, identity, cursorSecret));
}

const mediaDb = media && process.env.LF_MEDIA_LEGACY_FIXTURES === '1' && new pg.Pool({
  ...poolConfig(1800, 2000),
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
      identityDb?.query(`SELECT EXISTS (SELECT FROM public.identity_sessions),
        EXISTS (SELECT FROM public.claim_conversations)`),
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
await app.listen({ host: '0.0.0.0', port });
