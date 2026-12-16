import { registerSecurityHeaders } from './application/security-headers.js';
import { createDatabasePools } from './application/database.js';
import { registerReadiness } from './application/readiness.js';
import { registerImageWorkers, registerMaintenance, registerSemanticWorker } from './application/workers/lifecycle.js';
import Fastify from 'fastify';
import { loadOutboxKey } from './modules/identity/credentials.js';
import { registerIdentityRoutes } from './modules/identity/routes.js';
import { registerPasswordResetPage } from './modules/identity/reset-page.js';
import { registerGoogleRoutes } from './modules/identity/google-routes.js';
import { createGoogleIdentity, googleTokenVerifier } from './modules/identity/google.js';
import { createIdentityService } from './modules/identity/service.js';
import { createMediaStorage, mediaStorageEnabled } from './modules/media/storage.js';
import { registerSupabaseMedia } from './modules/media/supabase-routes.js';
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
import { registerConversationRoutes } from './modules/conversations/conversation-routes.js';
import { registerDocumentRoutes } from './modules/documents/routes.js';
import { registerMatchingRoutes } from './modules/matching/routes.js';
import { registerDismissalRoutes } from './modules/posts/dismissal-routes.js';
import { configuredSemanticMatcher } from './modules/matching/siglip.js';
import { itemCategories } from '@lost-found/post-rules/categories';

const semanticMatcher = configuredSemanticMatcher();
const documentMatchingEnabled = Boolean(process.env.LF_MATCHING_SERVICE_URL);
const documentProcessingEnabled = Boolean(process.env.LF_DOCUMENT_SERVICE_URL);

const cursorSecret = process.env.LF_CURSOR_SECRET;
if (!cursorSecret) throw new Error('LF_CURSOR_SECRET is required');

const port = Number(process.env.PORT ?? 4010);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const app = Fastify({
  logger: { serializers: { req: req => ({ method: req.method }) } },
  ajv: { customOptions: { coerceTypes: true } },
});
registerSecurityHeaders(app);
const origin = new URL(process.env.LF_PUBLIC_GATEWAY_ORIGIN ?? process.env.RENDER_EXTERNAL_URL ?? 'https://127.0.0.1');
if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') throw new Error('Invalid public gateway origin');
const media = mediaStorageEnabled() ? createMediaStorage(false, origin.origin) : undefined;
const { db, identityDb, imageWorkerDb } = createDatabasePools(Boolean(media));
db.on('error', () => app.log.error('Idle PostgreSQL connection failed'));
app.addHook('onClose', async () => db.end());

const identity = identityDb && createIdentityService(identityDb, loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY));
if (imageWorkerDb) registerImageWorkers(app, imageWorkerDb, origin.origin);

if (identityDb && identity) {
  if (semanticMatcher) registerSemanticWorker(app, identityDb, semanticMatcher, media);
  const googleClientId = process.env.LF_GOOGLE_WEB_CLIENT_ID;
  const googleIdentity = googleClientId && createGoogleIdentity(identityDb,
    loadOutboxKey(process.env.LF_IDENTITY_OUTBOX_KEY), googleTokenVerifier(googleClientId));
  app.register(scope => registerGoogleRoutes(scope, googleIdentity || undefined));
  registerMaintenance(app, identityDb, identity, googleIdentity || undefined);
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
  app.register(scope => registerMatchingRoutes(scope, identity, documentMatchingEnabled, Boolean(semanticMatcher)));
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

registerReadiness(app, { db, identityDb, imageWorkerDb, media });
registerPosts(app, db, cursorSecret, origin.origin, identity);
registerPublicShare(app);

process.once('SIGTERM', () => void app.close());
process.once('SIGINT', () => void app.close());
await app.listen({ host: process.env.LF_HTTP_HOST ?? '0.0.0.0', port });
