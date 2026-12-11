import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const root = new URL('../../../../', import.meta.url);
const core = new URL('apps/core/', root);
const require = createRequire(new URL('package.json', core));
const { PGlite } = await import(pathToFileURL(process.env.UC10_PGLITE_MODULE).href);
const Fastify = require('fastify');
const { createIdentityService } = await import(new URL('dist/modules/identity/service.js', core));
const { tokenDigest } = await import(new URL('dist/modules/identity/credentials.js', core));
const { registerPostReturns } = await import(new URL('dist/modules/posts/post-return-routes.js', core));
const { registerMyPosts } = await import(new URL('dist/modules/posts/my-posts.js', core));
const { registerClaimConversationRoutes } = await import(new URL('dist/modules/claims/claim-conversation-routes.js', core));
const { deliverReturnReminders } = await import(new URL('dist/modules/conversations/message-notifications.js', core));
const db = new PGlite();
const logs = [];
const stream = new Writable({ write(chunk, _encoding, done) { logs.push(chunk.toString()); done(); } });
const app = Fastify({ logger: { stream, serializers: { req: req => ({ method: req.method }) } } });
const base = '/api/v1/';

function initSql() {
  const init = readFileSync(new URL('db/init-local.sql', root), 'utf8');
  return init.replace(/^SELECT 'CREATE ROLE[\s\S]*?\\gexec\r?\n/gm, '')
    .split(/\r?\n/).flatMap(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('\\ir ')) return readFileSync(new URL('db/' + trimmed.slice(4), root), 'utf8');
      if (trimmed.startsWith('\\') || trimmed.endsWith('\\gset') || /^(BEGIN;|COMMIT;|ALTER ROLE.*PASSWORD|GRANT CONNECT ON DATABASE)/.test(trimmed)) return [];
      return line;
    }).join('\n');
}

async function initAccount({ moderated = false } = {}) {
  const id = randomUUID();
  const token = randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO public.identity_accounts (account_id,email_normalized,password_hash,verified_at,moderation_until)
    VALUES ($1,$2,'embedded fixture',now(),CASE WHEN $3::boolean THEN now() + interval '1 hour' END)`,
  [id, `uc07-${id}@example.test`, moderated]);
  await db.query(`INSERT INTO public.identity_sessions (token_digest, account_id, issued_at, expires_at)
    VALUES ($1,$2,now(),now()+interval '8 hours')`, [tokenDigest(token), id]);
  return { id, token };
}

function identityPool() {
  let previous = Promise.resolve();
  return {
    async connect() {
      const ready = previous;
      let release;
      previous = new Promise(resolve => { release = resolve; });
      await ready;
      return {
        async query(query, values) {
          if (query === 'BEGIN') {
            await db.exec('BEGIN; SET LOCAL ROLE core_identity;');
            return;
          }
          if (query === 'COMMIT' || query === 'ROLLBACK') return db.exec(query);
          return db.query(query, values);
        },
        release,
      };
    },
  };
}

async function http(path, status, token, method = 'GET', payload) {
  const reply = await app.inject({ url: base + path, method,
    ...(token && { headers: { authorization: 'Bearer ' + token } }), payload });
  assert.equal(reply.statusCode, status, `${method} ${path}: ${reply.body}`);
  if (/\/(verification-question|claim)/.test(path)) assert.equal(reply.headers['cache-control'], 'no-store');
  return reply;
}

async function seedPost(id, author, partner, type) {
  await db.query(`
    INSERT INTO public.posts
      (post_id,type,title,description,category_id,area_id,occurred_at,published_at,status,visibility,
       custody,author_display_name,author_account_id,share_url)
    VALUES ($1,$2,'Fixture post','Fixture description for UC10.',
      'uncategorized','library',now(),now(),'open','visible',$3,'Fixture',$4,'https://localhost')`,
  [id, type, type === 'found' ? 'heldByFinder' : null, author]);
  if (partner) await db.query(`INSERT INTO public.post_interactions VALUES ($1,$2,$3,$4,$5,$6,true)`,
    [type === 'found' ? 'claim' : 'response', id + '-interaction', id, type, partner, type === 'found' ? 'approved' : 'accepted']);
}

try {
  await db.exec('CREATE ROLE core_reader; CREATE ROLE core_media; CREATE ROLE core_identity; CREATE ROLE identity_worker; CREATE ROLE profile_audit_reader;');
  await db.exec(initSql());
  const owner = await initAccount(), partner = await initAccount(), stranger = await initAccount(), admin = await initAccount();
  await db.query("UPDATE public.identity_accounts SET role = 'admin' WHERE account_id = $1", [admin.id]);
  await db.query('INSERT INTO public.return_review_readers VALUES ($1), ($2)', [admin.id, stranger.id]);
  for (const [id, type] of [['uc10-found', 'found'], ['uc10-lost', 'lost']]) await seedPost(id, owner.id, partner.id, type);
  await seedPost('uc10-close', owner.id, null, 'found');
  await db.query(`INSERT INTO public.claim_conversations (conversation_id, post_id, response_id, updated_at)
    VALUES ('uc10-chat', 'uc10-lost', 'uc10-lost-interaction', clock_timestamp())`);
  const identity = createIdentityService(identityPool(), randomBytes(32));
  app.register(scope => registerPostReturns(scope, identity, 'test-cursor-secret'));
  app.register(scope => registerMyPosts(scope, identity, 'test-cursor-secret', 'https://localhost'));
  app.register(scope => registerClaimConversationRoutes(scope, identity, 'test-cursor-secret'));
  const closures = id => `posts/${id}/closures`;
  const returnedViaApp = { reason: 'returnedViaApp' };
  assert.ok((await http('me/posts/uc10-close', 200, owner.token)).json().returnActions.canClose);
  await http(closures('uc10-found'), 401, undefined, 'POST', returnedViaApp);
  await http(closures('uc10-found'), 404, stranger.token, 'POST', returnedViaApp);
  const started = (await http(closures('uc10-found'), 200, owner.token, 'POST', returnedViaApp)).json();
  const requestId = started.returnRequest.requestId;
  const requestPath = `posts/uc10-found/return-requests/${requestId}`;
  assert.equal(started.status, 'pendingReturnConfirmation');
  assert.equal(started.returnRequest.viewerRole, 'initiator');
  assert.equal(started.returnRequest.viewerItemRole, 'finder');
  await http(requestPath, 404, stranger.token);
  const foundCounterpart = (await http(requestPath, 200, partner.token)).json();
  assert.equal(foundCounterpart.viewerRole, 'counterpart');
  assert.equal(foundCounterpart.viewerItemRole, 'owner');
  await http('posts/uc10-found/return-confirmations', 409, owner.token, 'POST', { requestId });
  await db.query("UPDATE public.post_returns SET started_at = clock_timestamp() - interval '49 hours' WHERE request_id = $1", [requestId]);
  await db.exec('SET ROLE identity_worker');
  try {
    await deliverReturnReminders(db);
    await deliverReturnReminders(db);
  } finally {
    await db.exec('RESET ROLE');
  }
  const reminders = (await http('me/notifications', 200, partner.token)).json().items.filter(item => item.resourceId === requestId);
  assert.equal(reminders.length, 2);
  assert.ok(reminders.every(item => item.postId === 'uc10-found' && item.event === 'returnReminder'));
  assert.equal((await http('me/notifications', 200, owner.token)).json().items.some(item => item.resourceId === requestId), false);
  const confirm = (await http('posts/uc10-found/return-confirmations', 200, partner.token, 'POST', { requestId })).json();
  assert.equal(confirm.status, 'returned');
  await http('posts/uc10-found/reopenings', 409, owner.token, 'POST');

  const lostStarted = (await http(closures('uc10-lost'), 200, partner.token, 'POST', returnedViaApp)).json().returnRequest;
  assert.equal(lostStarted.viewerItemRole, 'finder');
  const lost = lostStarted.requestId;
  assert.equal((await http('conversations/uc10-chat', 200, partner.token)).json().returnActions.activeReturnRequestId, lost);
  await http('conversations/uc10-chat', 404, stranger.token);
  const cancelPath = `posts/uc10-lost/return-requests/${lost}/my-cancellation`;
  const dispute = { reason: 'other', returnRequestId: lost, note: 'Fixture dispute' };
  await http('posts/uc10-lost/reports', 404, stranger.token, 'POST', dispute);
  const receipt = (await http('posts/uc10-lost/reports', 201, partner.token, 'POST', dispute)).json();
  await http('me/reports/' + receipt.reportId, 404, owner.token);
  await http('me/reports/' + receipt.reportId, 200, partner.token);
  const lostPath = `posts/uc10-lost/return-requests/${lost}`;
  const lostCounterpart = (await http(lostPath, 200, owner.token)).json();
  assert.equal(lostCounterpart.viewerItemRole, 'owner');
  assert.equal(lostCounterpart.myDisputeReceipt, null);
  assert.equal((await http(lostPath, 200, partner.token)).json().myDisputeReceipt.reportId, receipt.reportId);
  await http('posts/uc10-lost/reports', 409, partner.token, 'POST', dispute);
  await http('admin/return-reviews', 403, stranger.token);
  assert.ok((await http('admin/return-reviews', 200, admin.token)).json().items.some(item => item.requestId === lost));
  assert.equal((await http(cancelPath, 200, owner.token, 'PUT', { agreed: true })).json().status, 'pendingReturnConfirmation');
  assert.equal((await http(cancelPath, 200, partner.token, 'PUT', { agreed: true })).json().status, 'open');
  const restarted = (await http(closures('uc10-lost'), 200, owner.token, 'POST', returnedViaApp)).json().returnRequest;
  assert.equal(restarted.viewerItemRole, 'owner');
  const later = restarted.requestId;
  await db.query("UPDATE public.post_returns SET started_at = clock_timestamp() - interval '168 hours' WHERE request_id = $1", [later]);
  const expired = await http('posts/uc10-lost/return-confirmations', 409, partner.token, 'POST', { requestId: later });
  assert.equal(expired.json().code, 'RETURN_CONFIRMATION_CONFLICT');
  const expiredView = (await http(`posts/uc10-lost/return-requests/${later}`, 200, partner.token)).json();
  assert.equal(expiredView.viewerItemRole, 'finder');
  assert.equal(expiredView.canConfirm, false);
  assert.equal(expiredView.confirmationExpired, true);
  assert.equal(expiredView.needsReview, true);
  assert.ok((await http('admin/return-reviews', 200, admin.token)).json().items.some(item => item.requestId === later));
  await http('posts/uc10-lost/return-confirmations', 400, owner.token, 'POST', { requestId: 10 });

  await http(closures('uc10-close'), 404, partner.token, 'POST', { reason: 'postedByMistake' });
  await http(closures('uc10-close'), 200, owner.token, 'POST', { reason: 'postedByMistake' });
  await http('posts/uc10-close/reopenings', 200, owner.token, 'POST');
  await http(closures('uc10-close'), 200, owner.token, 'POST', { reason: 'resolvedElsewhere' });
  await db.query("UPDATE public.posts SET lifecycle_changed_at = clock_timestamp() - interval '168 hours' WHERE post_id = 'uc10-close'");
  await http('posts/uc10-close/reopenings', 409, owner.token, 'POST');
  await db.query("UPDATE public.post_returns SET started_at = clock_timestamp() - interval '71 hours' WHERE request_id = $1", [later]);
  await http('posts/uc10-lost/return-confirmations', 200, partner.token, 'POST', { requestId: later });
  assert.equal((await http('conversations/uc10-chat', 200, partner.token)).json().mode, 'readOnly');
  await http('conversations/uc10-chat/messages', 409, partner.token, 'POST', { text: 'Fixture message' });
  console.log('UC10 Fastify / PostgreSQL functional smoke passed');
} finally {
  await app.close();
  await db.close();
}
