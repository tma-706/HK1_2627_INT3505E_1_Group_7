import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const root = new URL('../../../../', import.meta.url);
const core = new URL('apps/core/', root);
const require = createRequire(new URL('package.json', core));
const { PGlite } = await import(pathToFileURL(process.env.UC07_PGLITE_MODULE).href);
const Fastify = require('fastify');
const { createIdentityService } = await import(new URL('dist/modules/identity/service.js', core));
const { tokenDigest } = await import(new URL('dist/modules/identity/credentials.js', core));
const { registerVerificationRoutes } = await import(new URL('dist/modules/posts/verification-routes.js', core));
const { registerPostDrafts } = await import(new URL('dist/modules/posts/drafts.js', core));
const { registerPosts } = await import(new URL('dist/modules/posts/feed.js', core));
const db = new PGlite();
const logs = [];
const stream = new Writable({ write(chunk, _encoding, done) { logs.push(chunk.toString()); done(); } });
const app = Fastify({ logger: { stream, serializers: { req: req => ({ method: req.method }) } } });
const origin = 'https://localhost';
const base = '/api/v1/';
const first = 'Ở mặt trong ví có dấu hiệu riêng nào?';
const second = 'Móc khóa có đường chỉ màu gì?';

function initSql() {
  const init = readFileSync(new URL('db/init-local.sql', root), 'utf8');
  return init.replace(/^SELECT 'CREATE ROLE[\s\S]*?\\gexec\r?\n/gm, '')
    .split(/\r?\n/).flatMap(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('\\ir ')) return readFileSync(new URL('db/' + trimmed.slice(4), root), 'utf8');
      if (trimmed.startsWith('\\') || trimmed.endsWith('\\gset') || /^(BEGIN;|COMMIT;|ALTER ROLE.*PASSWORD|GRANT CONNECT ON DATABASE campus)/.test(trimmed)) return [];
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

async function initLegacyPost(id, author, claimant, knownHistory) {
  await db.query(`INSERT INTO public.posts
    (post_id,type,title,description,category_id,area_id,occurred_at,published_at,status,visibility,
     custody,author_display_name,author_account_id,share_url)
    VALUES ($1,'found','Bài Found cũ','Bài báo nhặt từ trước khi nâng cấp.',
      'uncategorized','library',now(),now(),'open','visible','heldByFinder','Fixture',$2,'https://localhost')`, [id, author]);
  const claimId = randomUUID();
  await db.query(`INSERT INTO public.post_interactions
    VALUES ('claim',$1,$2,'found',$3,'expired',true)`, [claimId, id, claimant]);
  if (knownHistory) await db.query(`INSERT INTO public.post_interaction_events
    VALUES ($1,'claim',$2,$3,'claimSubmitted',now())`, [randomUUID(), claimId, id]);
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

try {
  await db.exec('CREATE ROLE core_reader; CREATE ROLE core_media; CREATE ROLE core_identity; CREATE ROLE identity_worker; CREATE ROLE profile_audit_reader;');
  const init = initSql();
  const migration = readFileSync(new URL('db/migrations/011_verification_claims.sql', root), 'utf8');
  const split = init.indexOf(migration);
  assert.ok(split > 0);
  await db.exec(init.slice(0, split));
  const owner = await initAccount(), claimant = await initAccount(), stranger = await initAccount();
  const moderated = await initAccount({ moderated: true });
  await initLegacyPost('legacy-submitted', owner.id, claimant.id, true);
  await initLegacyPost('legacy-uncertain', owner.id, claimant.id, false);
  await db.exec(init.slice(split));
  const { rows: legacy } = await db.query(`SELECT post_id, first_claim_at IS NOT NULL AS locked, verification_history_unresolved
    FROM public.posts WHERE post_id LIKE 'legacy-%' ORDER BY post_id`);
  assert.deepEqual(legacy, [
    { post_id: 'legacy-submitted', locked: true, verification_history_unresolved: false },
    { post_id: 'legacy-uncertain', locked: false, verification_history_unresolved: true },
  ]);
  const identity = createIdentityService(identityPool(), randomBytes(32));
  app.register(scope => registerVerificationRoutes(scope, identity));
  app.register(scope => registerPostDrafts(scope, identity, origin));
  registerPosts(app, db, 'embedded-test-cursor', origin);
  await http('posts/legacy-submitted/verification-questions', 404, owner.token);
  const pending = await http('posts/legacy-uncertain/verification-questions', 409, owner.token, 'PUT', { questions: [first] });
  assert.equal(pending.json().code, 'STATE_CONFLICT');

  const fields = { type: 'found', title: 'Ví thử xác minh', description: 'Một chiếc ví được tìm thấy ở thư viện.',
    occurredAt: new Date().toISOString(), custody: 'heldByFinder',
    privateNote: 'Synthetic private note for the log check.',
    location: { kind: 'point', point: { latitude: 21.037, longitude: 105.782 } } };
  const draft = (await http('post-drafts', 201, owner.token, 'POST', fields)).json();
  const draftPath = 'post-drafts/' + draft.draftId;
  const draftQuestions = draftPath + '/verification-questions';
  await http(draftPath + '/publications', 422, owner.token, 'POST', { textReviewId: randomUUID() });
  for (const questions of [[], ['a'.repeat(9)], ['a'.repeat(201)], [' '.repeat(10)], [first + '\0']]) {
    await http(draftQuestions, 400, owner.token, 'PUT', { questions });
  }
  await http(draftQuestions, 200, owner.token, 'PUT', { questions: ['ơ'.repeat(10), '😃'.repeat(200)] });
  await http(draftQuestions, 200, owner.token, 'PUT', { questions: [first] });
  const reviewPath = draftPath + '/text-redaction-reviews';
  const requestReview = { title: fields.title, description: fields.description };
  const firstReview = (await http(reviewPath, 201, owner.token, 'POST', requestReview)).json();
  const masked = 'Một chiếc ví được tìm thấy ở [đã che khu vực].';
  await http(`${reviewPath}/${firstReview.reviewId}/manual-redaction`, 200, owner.token, 'PUT',
    { titlePreview: fields.title, descriptionPreview: masked });
  await http(draftQuestions, 200, owner.token, 'PUT', { questions: [second] });
  const revised = (await http(reviewPath, 201, owner.token, 'POST', requestReview)).json();
  assert.notEqual(revised.reviewId, firstReview.reviewId);
  assert.equal(revised.descriptionPreview, masked);
  assert.equal(revised.mode, 'manual');
  await http(`${reviewPath}/${firstReview.reviewId}`, 404, owner.token);
  await http(`${reviewPath}/${revised.reviewId}`, 404, stranger.token);
  const post = (await http(draftPath + '/publications', 201, owner.token, 'POST', { textReviewId: revised.reviewId })).json();
  const pp = 'posts/' + post.postId;
  const questionsPath = pp + '/verification-questions';
  const before = (await http(questionsPath, 200, owner.token)).json().questions;
  assert.equal(before[0].text, second);
  for (const questions of [[], [first, first, first, first], ['ơ'.repeat(9)], ['😃'.repeat(201)], [' '.repeat(10)], [first + '\0']]) {
    await http(questionsPath, 400, owner.token, 'PUT', { questions });
  }
  await http(questionsPath, 400, owner.token, 'PUT', { questions: [first], correctAnswer: 'Fixture ignored' });
  assert.deepEqual((await http(questionsPath, 200, owner.token)).json().questions, before);
  assert.equal((await http(questionsPath, 401)).headers['www-authenticate'], 'Bearer');
  await http(questionsPath, 403, moderated.token);
  await http(questionsPath, 404, claimant.token);
  assert.equal((await http(pp, 200)).json().verificationQuestions, undefined);
  for (const path of ['posts', 'posts?q=' + encodeURIComponent('thử xác minh')]) {
    const { items } = (await http(path, 200)).json();
    const publicView = items.find(item => item.postId === post.postId);
    assert.ok(publicView);
    assert.equal(publicView.verificationQuestions, undefined);
  }
  const suggest = await http(pp + '/verification-question-suggestions', 200, owner.token, 'POST');
  assert.equal(suggest.json().source, 'categoryTemplate');
  assert.equal(suggest.headers['cache-control'], 'no-store');
  const answer = questionId => ({ answers: [{ questionId, answer: 'Ngay bên dưới khóa kéo.' }] });
  await http(pp + '/claims', 422, claimant.token, 'POST', answer(randomUUID()));
  await db.exec(`CREATE FUNCTION public.uc07_simulated_insert_failure() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Synthetic persistence failure'; END; $$;
    CREATE TRIGGER uc07_simulated_insert_failure BEFORE INSERT ON public.post_interaction_events
      FOR EACH ROW EXECUTE FUNCTION public.uc07_simulated_insert_failure();`);
  await http(pp + '/claims', 503, claimant.token, 'POST', answer(before[0].questionId));
  await db.exec(`DROP TRIGGER uc07_simulated_insert_failure ON public.post_interaction_events;
    DROP FUNCTION public.uc07_simulated_insert_failure();`);
  const { rows: [afterFailure] } = await db.query(`
    SELECT first_claim_at IS NULL AS unlocked, NOT EXISTS (
      SELECT 1 FROM public.claim_submissions WHERE post_id = $1
    ) AS no_claim FROM public.posts WHERE post_id = $1`, [post.postId]);
  assert.deepEqual(afterFailure, { unlocked: true, no_claim: true });
  const edited = (await http(questionsPath, 200, owner.token, 'PUT', { questions: [first] })).json().questions;
  await http(pp + '/claims', 422, claimant.token, 'POST', answer(before[0].questionId));
  const receipt = await http(pp + '/claims', 201, claimant.token, 'POST', answer(edited[0].questionId));
  const savedClaimPath = receipt.headers.location.slice(base.length);
  assert.deepEqual((await http(savedClaimPath, 200, owner.token)).json(), receipt.json());
  assert.deepEqual((await http(savedClaimPath, 200, claimant.token)).json(), receipt.json());
  await http(savedClaimPath, 404, stranger.token);
  await http('posts/legacy-submitted/claims/' + receipt.json().claimId, 404, claimant.token);
  await http(pp + '/claim-questions', 409, claimant.token);
  for (const status of ['withdrawn', 'expired', 'rejected']) {
    await db.query('UPDATE public.post_interactions SET status = $1 WHERE interaction_id = $2', [status, receipt.json().claimId]);
    const blocked = await http(questionsPath, 409, owner.token, 'PUT', { questions: [second] });
    assert.equal(blocked.json().code, 'VERIFICATION_QUESTIONS_LOCKED');
  }
  for (let i = 0; i < 2; i++) {
    const other = (await http(pp + '/claims', 201, claimant.token, 'POST', answer(edited[0].questionId))).json();
    await db.query("UPDATE public.post_interactions SET status = 'rejected' WHERE interaction_id = $1", [other.claimId]);
  }
  await http(pp + '/claim-questions', 409, claimant.token);
  const quota = await http(pp + '/claims', 429, claimant.token, 'POST', answer(edited[0].questionId));
  assert.ok(Number(quota.headers['retry-after']) > 0);
  assert.equal(quota.json().code, 'CLAIM_ATTEMPT_LIMIT');
  await db.exec('SET ROLE core_reader');
  await assert.rejects(db.query('SELECT answer FROM public.claim_verification_answers'), { code: '42501' });
  await db.exec('RESET ROLE');
  const recordedLogs = logs.join('');
  for (const privateValue of [first, second, fields.privateNote, 'Ngay bên dưới khóa kéo.', owner.token, claimant.token]) {
    assert.ok(!recordedLogs.includes(privateValue), 'Request content or credential was logged');
  }
  for (const route of ['post-drafts/:draftId/verification-questions', 'posts/:postId/claims']) {
    assert.ok(recordedLogs.includes(route), 'Missing timing for ' + route);
  }
  console.log('Embedded PostgreSQL passed migration 001–011, legacy history, real CoreSession and role grants, draft and publication, manual redaction, privacy, transaction rollback, both sequential write orders, claim quota and terminal-state lock.');
} catch (error) {
  console.error(error.code ?? error.name, error.message);
  process.exitCode = 1;
} finally {
  await app.close();
  await db.close();
}
