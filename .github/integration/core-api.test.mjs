import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { after, before, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const coreRequire = createRequire(path.join(root, 'apps/core/package.json'));
const { Pool } = coreRequire('pg');

const apiPrefix = '/api/v1';
const password = 'Correct-Horse-Battery-42!';
const campusPoint = { latitude: 21.0389, longitude: 105.78243 };
const runId = `${Date.now()}-${randomBytes(3).toString('hex')}`;
const matchingToken = randomBytes(32).toString('base64url');
const matchingScores = new Map();

let adminPool;
let server;
let dependencyServer;
let baseUrl;
let startupOutput = '';
let outboxKey;
let decryptToken;
let emailCode;
let owner;
let claimant;
let stranger;
let lostPost;
let foundPost;
let secondFoundPost;
let rejectedFoundPost;

function appendOutput(chunk) {
  startupOutput = (startupOutput + chunk.toString()).slice(-12_000);
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function getFreePort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startDependencyStub() {
  dependencyServer = createHttpServer(async (request, response) => {
    const uri = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET' && uri.pathname === '/integration-media/' && uri.searchParams.get('list-type') === '2') {
      response.writeHead(200, { 'content-type': 'application/xml' }).end('<ListBucketResult/>');
      return;
    }
    if (request.method !== 'POST' || request.url !== '/rank'
      || request.headers.authorization !== `Bearer ${matchingToken}`) {
      response.writeHead(404).end();
      return;
    }

    try {
      let body = '';
      for await (const chunk of request.setEncoding('utf8')) body += chunk;
      const { candidates } = JSON.parse(body);
      // Return low scores first and reverse the tie order to exercise sorting in Core.
      const items = candidates.map(({ postId }) => ({
        candidatePostId: postId,
        score: matchingScores.get(postId) ?? 0,
      })).sort((a, b) => a.score - b.score || b.candidatePostId.localeCompare(a.candidatePostId));
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ items }));
    } catch {
      response.writeHead(400).end();
    }
  });
  dependencyServer.listen(0, '127.0.0.1');
  await once(dependencyServer, 'listening');
  return `http://127.0.0.1:${dependencyServer.address().port}`;
}

function assertLocalDatabase(urlValue, label) {
  let parsed;
  try {
    parsed = new URL(urlValue);
  } catch {
    throw new Error(`${label} must be a valid PostgreSQL URL.`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(`${label} must point to localhost. Remote/staging/production databases are not allowed.`);
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function apiRequest(pathname, options = {}) {
  const { token, method = 'GET', body, headers = {} } = options;
  const requestHeaders = { ...headers };
  if (token) requestHeaders.authorization = `Bearer ${token}`;
  if (body !== undefined) requestHeaders['content-type'] = 'application/json';

  const response = await fetch(`${baseUrl}${apiPrefix}${pathname}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const raw = await response.text();
  let parsed;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch { parsed = raw; }
  }
  return { status: response.status, headers: response.headers, body: parsed };
}

async function waitForApi(child, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Core API exited before becoming ready.\n${startupOutput}`);
    }
    try {
      const response = await fetch(`${baseUrl}/ready`, { signal: AbortSignal.timeout(1500) });
      if (response.status === 200) {
        const body = await response.json();
        if (body.status === 'ready') return;
      }
    } catch {
      // Startup can take a few seconds while Fastify and PostgreSQL connect.
    }
    await delay(300);
  }
  throw new Error(`Core API did not become ready within ${timeoutMs}ms.\n${startupOutput}`);
}

async function readOutboxCode(email, purpose = 'verification') {
  const jobsTable = purpose === 'verification' ? 'identity_email_jobs' : 'identity_password_reset_jobs';
  const tokensTable = purpose === 'verification' ? 'identity_verification_tokens' : 'identity_password_reset_tokens';
  const { rows } = await adminPool.query(`
    SELECT job.event_id, job.encrypted_token
    FROM public.${jobsTable} job
    JOIN public.${tokensTable} token ON token.token_digest = job.token_digest
    JOIN public.identity_accounts account ON account.account_id = token.account_id
    WHERE account.email_normalized = $1 AND job.encrypted_token IS NOT NULL
    ORDER BY token.issued_at DESC, job.event_id DESC
    LIMIT 1`, [email.toLowerCase()]);
  assert.ok(rows[0], `No pending ${purpose} email outbox job found for ${email}`);
  const token = decryptToken(rows[0].encrypted_token, outboxKey, rows[0].event_id);
  return emailCode(token, outboxKey);
}

async function createVerifiedUser(label) {
  const email = `integration-${label}-${runId}@example.test`;
  const registration = await apiRequest('/accounts', {
    method: 'POST', body: { email: ` ${email.toUpperCase()} `, password },
  });
  assert.equal(registration.status, 202, `Registration failed: ${JSON.stringify(registration.body)}`);
  assert.equal(registration.body.status, 'received');
  assert.match(registration.headers.get('location') ?? '', /\/api\/v1\/email-request-status\//);
  assert.equal(registration.headers.get('cache-control'), 'no-store');

  const code = await readOutboxCode(email, 'verification');
  const verification = await apiRequest('/email-verifications', {
    method: 'POST', body: { email, code },
  });
  assert.equal(verification.status, 204, `Email verification failed: ${JSON.stringify(verification.body)}`);

  const login = await apiRequest('/auth/sessions', {
    method: 'POST', body: { email, password },
  });
  assert.equal(login.status, 200, `Login failed: ${JSON.stringify(login.body)}`);
  assert.equal(login.body.tokenType, 'Bearer');
  assert.equal(typeof login.body.accessToken, 'string');
  assert.equal(login.body.accessToken.length, 43);
  return { email, password, accountId: login.body.accountId, token: login.body.accessToken };
}

async function assertPasswordChanged(account, newPassword) {
  const oldSession = await apiRequest('/auth/sessions/current', { token: account.token });
  assert.equal(oldSession.status, 401);
  const oldPasswordLogin = await apiRequest('/auth/sessions', {
    method: 'POST', body: { email: account.email, password: account.password },
  });
  assert.equal(oldPasswordLogin.status, 401);
  const newPasswordLogin = await apiRequest('/auth/sessions', {
    method: 'POST', body: { email: account.email, password: newPassword },
  });
  assert.equal(newPasswordLogin.status, 200);
  assert.equal(newPasswordLogin.body.accountId, account.accountId);
}

async function createFoundPost(account, label) {
  const occurredAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const title = `Chùm chìa khóa ${label}`;
  const description = `Tìm thấy một chùm chìa khóa gần khu thư viện của trường ${label}.`;
  const draftResponse = await apiRequest('/post-drafts', {
    method: 'POST', token: account.token,
    body: {
      type: 'found', title, description, occurredAt,
      custody: 'heldByFinder',
      privateNote: `Ghi chú riêng ${label}: vật đang được giữ an toàn.`,
      publicLocationLabel: 'Khu vực thư viện',
      location: { kind: 'point', point: campusPoint },
    },
  });
  assert.equal(draftResponse.status, 201, `Found draft failed: ${JSON.stringify(draftResponse.body)}`);
  const draftId = draftResponse.body.draftId;

  const questionResponse = await apiRequest(`/post-drafts/${draftId}/verification-questions`, {
    method: 'PUT', token: account.token,
    body: { questions: ['Móc khóa có hình gì?'] },
  });
  assert.equal(questionResponse.status, 200, `Question setup failed: ${JSON.stringify(questionResponse.body)}`);
  assert.equal(questionResponse.body.questions.length, 1);

  const reviewResponse = await apiRequest(`/post-drafts/${draftId}/text-redaction-reviews`, {
    method: 'POST', token: account.token, body: { title, description },
  });
  assert.equal(reviewResponse.status, 201, `Text review failed: ${JSON.stringify(reviewResponse.body)}`);
  assert.equal(reviewResponse.body.publishable, true);

  const photoGate = await apiRequest(`/post-drafts/${draftId}/publications`, {
    method: 'POST', token: account.token, body: { textReviewId: reviewResponse.body.reviewId },
  });
  assert.equal(photoGate.status, 422);
  assert.equal(photoGate.body.errors[0].code, 'PHOTO_REQUIRED');

  // Model an image that has already completed the private-upload/redaction worker pipeline.
  // The API publication, claims and chat operations below remain real HTTP requests.
  const uploadId = `post-${randomUUID()}`;
  await adminPool.query(`
    INSERT INTO public.draft_photo_uploads
      (upload_id, draft_id, idempotency_key, content_type, size_bytes, sha256, form_fields,
       upload_expires_at, confirmation_expires_at, status, source_version, rendition_key, public_clues)
    VALUES ($1, $2, $3, 'image/webp', 4096, $4, '{}'::jsonb,
       now() + interval '1 hour', now() + interval '2 hours', 'ready', 'integration-v1', $5, $6::text[])`, [
    uploadId, draftId, `integration-${label}-${runId}`, 'a'.repeat(64),
    `integration/${uploadId}/redacted.webp`, ['metal key ring'],
  ]);
  await adminPool.query('UPDATE public.post_drafts SET photo_ids = ARRAY[$2]::text[] WHERE draft_id = $1', [draftId, uploadId]);

  const publishResponse = await apiRequest(`/post-drafts/${draftId}/publications`, {
    method: 'POST', token: account.token, body: { textReviewId: reviewResponse.body.reviewId },
  });
  assert.equal(publishResponse.status, 201, `Found publication failed: ${JSON.stringify(publishResponse.body)}`);
  assert.equal(publishResponse.body.type, 'found');
  assert.equal(publishResponse.body.status, 'open');
  assert.equal(publishResponse.body.visibility, 'visible');
  assert.ok(publishResponse.body.photos.length >= 1);
  return { ...publishResponse.body, draftId, uploadId };
}

async function createLostPost(account) {
  const occurredAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const draftResponse = await apiRequest('/post-drafts', {
    method: 'POST', token: account.token,
    body: {
      type: 'lost', title: 'Ví màu xanh bị thất lạc',
      description: 'Tôi để quên chiếc ví màu xanh gần thư viện trong khuôn viên trường.',
      occurredAt,
    },
  });
  assert.equal(draftResponse.status, 201, `Lost draft failed: ${JSON.stringify(draftResponse.body)}`);
  const missingLocation = await apiRequest(`/post-drafts/${draftResponse.body.draftId}/publications`, {
    method: 'POST', token: account.token, body: {},
  });
  assert.equal(missingLocation.status, 422);
  assert.equal(missingLocation.body.errors[0].code, 'LOCATION_REQUIRED');

  const updatedDraft = await apiRequest(`/post-drafts/${draftResponse.body.draftId}`, {
    method: 'PATCH', token: account.token,
    body: { location: { kind: 'circle', center: campusPoint, radiusM: 60 } },
  });
  assert.equal(updatedDraft.status, 200);

  const publish = await apiRequest(`/post-drafts/${draftResponse.body.draftId}/publications`, {
    method: 'POST', token: account.token, body: {},
  });
  assert.equal(publish.status, 201, `Lost publication failed: ${JSON.stringify(publish.body)}`);
  assert.equal(publish.body.type, 'lost');
  assert.equal(publish.body.status, 'open');
  return publish.body;
}

before(async () => {
  if (process.env.LF_TEST_DISPOSABLE !== '1') {
    throw new Error('Refusing to run integration tests. Set LF_TEST_DISPOSABLE=1 only for a disposable local database.');
  }
  const adminUrl = requiredEnv('LF_TEST_ADMIN_DATABASE_URL');
  assertLocalDatabase(adminUrl, 'LF_TEST_ADMIN_DATABASE_URL');
  const pgHost = requiredEnv('PGHOST').replace(/^\[|\]$/g, '').toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(pgHost)) {
    throw new Error('PGHOST must point to localhost; the suite will not start against a remote database.');
  }
  requiredEnv('PGDATABASE');
  requiredEnv('PGUSER');
  requiredEnv('PGPASSWORD');
  requiredEnv('LF_IDENTITY_DB_PASSWORD');
  if (process.env.PGUSER === (process.env.LF_IDENTITY_DB_USER ?? 'core_identity')) {
    throw new Error('The reader PGUSER and LF_IDENTITY_DB_USER must be different roles.');
  }
  process.env.PGSSLMODE = 'disable';
  delete process.env.PGSSLROOTCERT;
  delete process.env.PGSSLCERT;
  delete process.env.PGSSLKEY;

  outboxKey = Buffer.from(process.env.LF_IDENTITY_OUTBOX_KEY ?? randomBytes(32).toString('hex'), 'hex');
  if (outboxKey.length !== 32) throw new Error('LF_IDENTITY_OUTBOX_KEY must be 64 hexadecimal characters.');
  process.env.LF_IDENTITY_OUTBOX_KEY = outboxKey.toString('hex');
  process.env.LF_CURSOR_SECRET ??= randomBytes(32).toString('base64url');

  const credentialsModule = await import(pathToFileURL(path.join(root, 'apps/core/dist/modules/identity/credentials.js')).href);
  decryptToken = credentialsModule.decryptToken;
  emailCode = credentialsModule.emailCode;

  adminPool = new Pool({ connectionString: adminUrl, max: 3, connectionTimeoutMillis: 5000 });
  const { rows } = await adminPool.query('SELECT current_database() AS database_name');
  if (rows[0].database_name !== process.env.PGDATABASE) {
    throw new Error(`Admin and Core connections target different databases (${rows[0].database_name} vs ${process.env.PGDATABASE}).`);
  }
  await adminPool.query('SELECT 1');
  const migrationResult = await adminPool.query('SELECT version FROM public.schema_migrations');
  const appliedMigrations = new Set(migrationResult.rows.map(row => row.version));
  for (const version of ['024_handover_release', '025', '026', '029_document_processing_matching', '030_dismissed_found_posts', '037_lost_expiry_match_notifications',
    '038_conversation_handover']) {
    assert.ok(appliedMigrations.has(version), `Database is missing migration ${version}; initialize the latest Sprint 3 schema first.`);
  }

  const matchingOrigin = await startDependencyStub();
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const apiEnv = {
    ...process.env,
    PORT: String(port),
    LF_HTTP_HOST: '127.0.0.1',
    LF_PUBLIC_GATEWAY_ORIGIN: 'https://integration.local',
    LF_IMAGE_WORKER_ENABLED: '0',
    LF_MEDIA_PROVIDER: 's3',
    LF_S3_ENDPOINT: matchingOrigin,
    LF_S3_PUBLIC_ENDPOINT: 'https://media.integration.local',
    LF_S3_BUCKET: 'integration-media',
    LF_S3_ACCESS_KEY: 'integration-key',
    LF_S3_SECRET_KEY: 'integration-secret',
    LF_MATCHING_ORIGIN: matchingOrigin,
    LF_MATCHING_TOKEN: matchingToken,
    LF_MATCHING_MIN_SCORE: '0.90',
    PGSSLMODE: 'disable',
  };
  delete apiEnv.LF_PG_TLS_CA_PEM;
  delete apiEnv.PGSSLROOTCERT;
  delete apiEnv.PGSSLCERT;
  delete apiEnv.PGSSLKEY;
  delete apiEnv.LF_DOCUMENT_SERVICE_URL;
  delete apiEnv.LF_MATCHING_SERVICE_URL;
  delete apiEnv.RENDER;
  server = spawn(process.execPath, [path.join(root, 'apps/core/dist/api.js')], {
    cwd: root, env: apiEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', appendOutput);
  server.stderr.on('data', appendOutput);
  await waitForApi(server);
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([once(server, 'exit'), delay(5000)]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
  if (dependencyServer?.listening) {
    await new Promise(resolve => dependencyServer.close(resolve));
  }

  if (startupOutput) {
    try {
      const resultsDirectory = path.join(root, 'test-results');
      await mkdir(resultsDirectory, { recursive: true });
      await writeFile(path.join(resultsDirectory, 'core-api-server.log'), startupOutput, 'utf8');
    } catch (error) {
      console.error('Could not persist Core API startup log:', error);
    }
  }
  await adminPool?.end();
});

test('Sprint 3 Core API integration: identity, profile, posts, claims, conversations, privacy and handover', async t => {
  await t.test('rejects protected operations without a valid session', async () => {
    const response = await apiRequest('/me/posts');
    assert.equal(response.status, 401);
    assert.equal(response.body.code, 'SESSION_INVALID');
    assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  });

  await t.test('registers, verifies and authenticates independent users', async () => {
    owner = await createVerifiedUser('owner');
    claimant = await createVerifiedUser('claimant');
    stranger = await createVerifiedUser('stranger');

    const current = await apiRequest('/auth/sessions/current', { token: owner.token });
    assert.equal(current.status, 200);
    assert.equal(current.body.accountId, owner.accountId);

    const wrongPassword = await apiRequest('/auth/sessions', {
      method: 'POST', body: { email: owner.email, password: 'Definitely-Wrong-Password-42!' },
    });
    assert.equal(wrongPassword.status, 401);

    const categories = await apiRequest('/item-categories');
    assert.equal(categories.status, 200);
    assert.ok(Array.isArray(categories.body.items));
    assert.ok(categories.body.items.some(item => item.id === 'keys'));
    assert.ok(categories.body.items.some(item => item.strategy === 'document_fuzzy'));
  });

  await t.test('validates identity requests and integrates profile persistence', async () => {
    const invalidEmail = await apiRequest('/accounts', {
      method: 'POST', body: { email: 'not-an-email', password },
    });
    assert.equal(invalidEmail.status, 400);
    assert.equal(invalidEmail.body.code, 'INVALID_REQUEST');
    assert.equal(invalidEmail.headers.get('cache-control'), 'no-store');

    const invalidPassword = await apiRequest('/accounts', {
      method: 'POST', body: { email: 'invalid-password@example.test', password: 'short' },
    });
    assert.equal(invalidPassword.status, 400);

    const malformedOtp = await apiRequest('/email-verifications', {
      method: 'POST', body: { email: owner.email, code: '12A45' },
    });
    assert.equal(malformedOtp.status, 400);

    const profileBefore = await apiRequest('/me/profile', { token: owner.token });
    assert.equal(profileBefore.status, 200);
    assert.equal(profileBefore.body.accountId, owner.accountId);
    assert.equal(profileBefore.body.email, owner.email);

    const updatedProfile = await apiRequest('/me/profile', {
      method: 'PATCH', token: owner.token, body: { displayName: 'Integration Owner' },
    });
    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.displayName, 'Integration Owner');

    const invalidProfile = await apiRequest('/me/profile', {
      method: 'PATCH', token: owner.token, body: { displayName: 'contact@example.test' },
    });
    assert.equal(invalidProfile.status, 400);
    assert.equal(invalidProfile.body.errors[0].code, 'INVALID_DISPLAY_NAME');

    const profileAfterInvalidUpdate = await apiRequest('/me/profile', { token: owner.token });
    assert.equal(profileAfterInvalidUpdate.status, 200);
    assert.equal(profileAfterInvalidUpdate.body.displayName, 'Integration Owner',
      'a rejected profile update must not overwrite the last valid profile');
  });

  await t.test('rejects invalid draft payloads and invalid public-feed filters', async () => {
    const occurredAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const invalidType = await apiRequest('/post-drafts', {
      method: 'POST', token: owner.token,
      body: { type: 'unknown', title: 'Invalid type', description: 'A valid description.', occurredAt },
    });
    assert.equal(invalidType.status, 400);

    const blankTitle = await apiRequest('/post-drafts', {
      method: 'POST', token: owner.token,
      body: { type: 'lost', title: '   ', description: 'A valid description.', occurredAt },
    });
    assert.equal(blankTitle.status, 400);

    const invalidDate = await apiRequest('/post-drafts', {
      method: 'POST', token: owner.token,
      body: { type: 'lost', title: 'Invalid date', description: 'A valid description.', occurredAt: 'yesterday' },
    });
    assert.equal(invalidDate.status, 400);

    const invalidPublicType = await apiRequest('/posts?type=neither');
    assert.equal(invalidPublicType.status, 400);

    const invalidPublicLimit = await apiRequest('/posts?limit=0');
    assert.equal(invalidPublicLimit.status, 400);

    const invalidDateRange = await apiRequest(`/posts?from=${encodeURIComponent(occurredAt)}&to=${encodeURIComponent(occurredAt)}`);
    assert.equal(invalidDateRange.status, 400);
  });

  await t.test('publishes Lost privately and keeps it out of the public feed', async () => {
    lostPost = await createLostPost(owner);

    const ownerView = await apiRequest(`/me/posts/${lostPost.postId}`, { token: owner.token });
    assert.equal(ownerView.status, 200);
    assert.equal(ownerView.body.type, 'lost');

    const publicDetail = await apiRequest(`/posts/${lostPost.postId}`);
    assert.equal(publicDetail.status, 404);

    const publicFeed = await apiRequest('/posts');
    assert.equal(publicFeed.status, 200);
    assert.equal(publicFeed.body.items.some(item => item.postId === lostPost.postId), false);

    const suggestions = await apiRequest(`/me/posts/${lostPost.postId}/match-suggestions`,{ token: owner.token }
    );

    assert.equal(suggestions.status, 200);

    assert.ok(
      suggestions.body !== null &&
        typeof suggestions.body === 'object' &&
        !Array.isArray(suggestions.body),
      'Match suggestions endpoint should return a JSON object.'
    );

    const strangerSuggestions = await apiRequest(`/me/posts/${lostPost.postId}/match-suggestions`, { token: stranger.token });
    assert.equal(strangerSuggestions.status, 404);
  });

  await t.test('publishes Found only after question, redaction review and ready-photo gates', async () => {
    foundPost = await createFoundPost(owner, 'primary');
    assert.ok(foundPost.postId);

    const foreignDraftUpdate = await apiRequest(`/post-drafts/${foundPost.draftId}`, {
      method: 'PATCH', token: stranger.token, body: { title: 'Unauthorized title change' },
    });
    assert.equal(foreignDraftUpdate.status, 404,
      'a non-owner must not modify another account’s draft');

    const staleTextReview = await apiRequest(`/post-drafts/${foundPost.draftId}/text-redaction-reviews`, {
      method: 'POST', token: owner.token,
      body: { title: 'Tampered title', description: 'Tampered description after review.' },
    });
    assert.equal(staleTextReview.status, 409,
      'a review request whose text differs from the current draft must be rejected');

    const selfClaim = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: owner.token,
      body: { answers: [{ questionId: randomUUID(), answer: 'My own item.' }] },
    });
    assert.equal(selfClaim.status, 404, 'the author must not claim their own Found post');

    const ownerView = await apiRequest(`/me/posts/${foundPost.postId}`, { token: owner.token });
    assert.equal(ownerView.status, 200);
    assert.match(ownerView.body.privateNote, /Ghi chú riêng primary/);
    assert.equal(ownerView.body.status, 'open');

    const publicDetail = await apiRequest(`/posts/${foundPost.postId}`);
    assert.equal(publicDetail.status, 200);
    assert.equal(Object.hasOwn(publicDetail.body, 'privateNote'), false);
    assert.equal(Object.hasOwn(publicDetail.body, 'verificationQuestions'), false);
    assert.equal(publicDetail.body.type, 'found');

    const search = await apiRequest(`/posts?q=${encodeURIComponent('chìa khóa')}&type=found`);
    assert.equal(search.status, 200);
    const publicSearchItem = search.body.items.find(item => item.postId === foundPost.postId);
    assert.ok(publicSearchItem, 'the published Found post should be returned by public search');
    assert.equal(Object.hasOwn(publicSearchItem, 'privateNote'), false);
    assert.equal(Object.hasOwn(publicSearchItem, 'verificationQuestions'), false);

    const claimQuestions = await apiRequest(`/posts/${foundPost.postId}/claim-questions`, { token: claimant.token });
    assert.equal(claimQuestions.status, 200);
    assert.equal(claimQuestions.body.questions.length, 1);
    assert.ok(claimQuestions.body.questions[0].questionId);

    const ownerQuestions = await apiRequest(`/posts/${foundPost.postId}/claim-questions`, { token: owner.token });
    assert.equal(ownerQuestions.status, 404);

    const draftOwnerOnly = await apiRequest(`/post-drafts/${foundPost.draftId}`, { token: stranger.token });
    assert.equal(draftOwnerOnly.status, 404);
  });

  await t.test('supports per-user dismissal and restoration of Found posts', async () => {
    const initialFeed = await apiRequest('/posts?type=found', { token: claimant.token });
    assert.equal(initialFeed.status, 200);
    assert.ok(initialFeed.body.items.some(item => item.postId === foundPost.postId));

    const ownerDismissal = await apiRequest(`/me/dismissed-found-posts/${foundPost.postId}`, {
      method: 'PUT', token: owner.token,
    });
    assert.equal(ownerDismissal.status, 404);

    const dismissed = await apiRequest(`/me/dismissed-found-posts/${foundPost.postId}`, {
      method: 'PUT', token: claimant.token,
    });
    assert.equal(dismissed.status, 204);

    const filteredFeed = await apiRequest('/posts?type=found', { token: claimant.token });
    assert.equal(filteredFeed.body.items.some(item => item.postId === foundPost.postId), false);

    const publicGuestFeed = await apiRequest('/posts?type=found');
    assert.ok(publicGuestFeed.body.items.some(item => item.postId === foundPost.postId));

    const restored = await apiRequest(`/me/dismissed-found-posts/${foundPost.postId}`, {
      method: 'DELETE', token: claimant.token,
    });
    assert.equal(restored.status, 204);
    const restoredFeed = await apiRequest('/posts?type=found', { token: claimant.token });
    assert.ok(restoredFeed.body.items.some(item => item.postId === foundPost.postId));
  });

  await t.test('submits claims with current verification question IDs and rejects invalid/duplicate claims', async () => {
    const questions = await apiRequest(`/posts/${foundPost.postId}/claim-questions`, { token: claimant.token });
    const questionId = questions.body.questions[0].questionId;

    const { rows: [claimCountBeforeInvalidRequests] } = await adminPool.query(
      "SELECT count(*)::int AS count FROM public.post_interactions WHERE post_id = $1 AND interaction_kind = 'claim'", [foundPost.postId]);

    const staleQuestion = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId: randomUUID(), answer: 'Móc khóa hình chiếc lá đỏ.' }] },
    });
    assert.equal(staleQuestion.status, 422);
    assert.ok(Array.isArray(staleQuestion.body.errors));
    assert.equal(staleQuestion.body.errors[0].code, 'CLAIM_QUESTIONS_CHANGED');

    const blankAnswer = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId, answer: '   ' }] },
    });
    assert.equal(blankAnswer.status, 400, 'claim answers must contain non-whitespace text');

    const { rows: [claimCountAfterInvalidRequests] } = await adminPool.query(
      "SELECT count(*)::int AS count FROM public.post_interactions WHERE post_id = $1 AND interaction_kind = 'claim'", [foundPost.postId]);
    assert.equal(claimCountAfterInvalidRequests.count, claimCountBeforeInvalidRequests.count,
      'invalid claim requests must not leave partial claim records');

    const submitted = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId, answer: 'Móc khóa có hình chiếc lá màu đỏ.' }] },
    });
    assert.equal(submitted.status, 201, `Claim failed: ${JSON.stringify(submitted.body)}`);
    assert.equal(submitted.body.status, 'pending');
    assert.equal(submitted.body.answers.length, 1);
    assert.equal(submitted.body.conversationId, null);
    foundPost.claimId = submitted.body.claimId;

    const duplicate = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId, answer: 'Móc khóa có hình chiếc lá màu đỏ.' }] },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.code, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');

    const competing = await apiRequest(`/posts/${foundPost.postId}/claims`, {
      method: 'POST', token: stranger.token,
      body: { answers: [{ questionId, answer: 'Có vòng kim loại và móc khóa hình chiếc lá.' }] },
    });
    assert.equal(competing.status, 201, `Competing claim failed: ${JSON.stringify(competing.body)}`);
    foundPost.competingClaimId = competing.body.claimId;

    const notification = await adminPool.query(`SELECT count(*)::int AS count FROM public.notifications
      WHERE event = 'newClaim' AND claim_id = $1 AND recipient_account_id = $2`, [foundPost.claimId, owner.accountId]);
    assert.equal(notification.rows[0].count, 1, 'Claim and author notification should be persisted together.');

    const myClaims = await apiRequest('/me/claims?role=sent', { token: claimant.token });
    assert.equal(myClaims.status, 200);
    assert.ok(myClaims.body.items.some(item => item.claimId === foundPost.claimId));
  });

  await t.test('serializes concurrent claims and concurrent decisions for the same Found post', async () => {
    const concurrencyPost = await createFoundPost(owner, 'concurrency');
    const claimantQuestions = await apiRequest(`/posts/${concurrencyPost.postId}/claim-questions`, { token: claimant.token });
    assert.equal(claimantQuestions.status, 200);
    const questionId = claimantQuestions.body.questions[0].questionId;
    const claimPayload = { answers: [{ questionId, answer: 'Móc khóa có vòng kim loại.' }] };

    const concurrentClaims = await Promise.all([
      apiRequest(`/posts/${concurrencyPost.postId}/claims`, { method: 'POST', token: claimant.token, body: claimPayload }),
      apiRequest(`/posts/${concurrencyPost.postId}/claims`, { method: 'POST', token: claimant.token, body: claimPayload }),
    ]);
    assert.deepEqual(concurrentClaims.map(response => response.status).sort((a, b) => a - b), [201, 409],
      'two simultaneous claims by the same account must not create two active claims');
    const firstClaim = concurrentClaims.find(response => response.status === 201).body;
    assert.ok(firstClaim.claimId);

    const { rows: [firstClaimNotification] } = await adminPool.query(`
      SELECT count(*)::int AS count FROM public.notifications
      WHERE event = 'newClaim' AND claim_id = $1 AND recipient_account_id = $2`,
    [firstClaim.claimId, owner.accountId]);
    assert.equal(firstClaimNotification.count, 1, 'the winning claim must create exactly one notification');

    const strangerQuestions = await apiRequest(`/posts/${concurrencyPost.postId}/claim-questions`, { token: stranger.token });
    assert.equal(strangerQuestions.status, 200);
    const secondClaimResponse = await apiRequest(`/posts/${concurrencyPost.postId}/claims`, {
      method: 'POST', token: stranger.token,
      body: { answers: [{ questionId: strangerQuestions.body.questions[0].questionId, answer: 'Có móc khóa kim loại.' }] },
    });
    assert.equal(secondClaimResponse.status, 201);
    const secondClaim = secondClaimResponse.body;

    const invalidDecision = await apiRequest(
      `/posts/${concurrencyPost.postId}/claims/${firstClaim.claimId}/decisions`,
      { method: 'POST', token: owner.token, body: { decision: 'maybe' } },
    );
    assert.equal(invalidDecision.status, 400);

    const concurrentDecisions = await Promise.all([
      apiRequest(`/posts/${concurrencyPost.postId}/claims/${firstClaim.claimId}/decisions`, {
        method: 'POST', token: owner.token, body: { decision: 'approve' },
      }),
      apiRequest(`/posts/${concurrencyPost.postId}/claims/${secondClaim.claimId}/decisions`, {
        method: 'POST', token: owner.token, body: { decision: 'approve' },
      }),
    ]);
    assert.deepEqual(concurrentDecisions.map(response => response.status), [200, 200],
      'distinct claims may both be approved before a return starts');

    const { rows: interactionRows } = await adminPool.query(`
      SELECT interaction_id, status FROM public.post_interactions
      WHERE post_id = $1 AND interaction_kind = 'claim' ORDER BY interaction_id`, [concurrencyPost.postId]);
    assert.deepEqual(interactionRows.map(row => row.status), ['approved', 'approved']);

    const { rows: [conversationCount] } = await adminPool.query(`
      SELECT count(*)::int AS count FROM public.claim_conversations WHERE post_id = $1`, [concurrencyPost.postId]);
    assert.equal(conversationCount.count, 2, 'each approved claim creates one conversation');

    const { rows: [decisionNotifications] } = await adminPool.query(`
      SELECT count(*)::int AS count FROM public.notifications
      WHERE event = 'claimDecision' AND claim_id IN ($1, $2)`, [firstClaim.claimId, secondClaim.claimId]);
    assert.equal(decisionNotifications.count, 2, 'the decision transaction must create a notification for each changed claim');
  });

  await t.test('paginates public Found-post feeds and rejects malformed cursors', async () => {
    const firstPage = await apiRequest('/posts?type=found&limit=1');
    assert.equal(firstPage.status, 200);
    assert.equal(firstPage.body.items.length, 1);
    assert.ok(firstPage.body.nextCursor, 'more than one open Found post should produce a cursor');

    const secondPage = await apiRequest(`/posts?type=found&limit=1&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`);
    assert.equal(secondPage.status, 200);
    assert.equal(secondPage.body.items.length, 1);
    assert.notEqual(secondPage.body.items[0].postId, firstPage.body.items[0].postId,
      'adjacent pages must not repeat the same post');

    const malformedCursor = await apiRequest('/posts?type=found&limit=1&cursor=not-a-valid-cursor');
    assert.equal(malformedCursor.status, 400);
  });

  await t.test('allows only the owner to approve a claim and creates a participant-only conversation', async () => {
    const ownerClaims = await apiRequest(`/posts/${foundPost.postId}/claims`, { token: owner.token });
    assert.equal(ownerClaims.status, 200);
    assert.ok(ownerClaims.body.items.some(item => item.claimId === foundPost.claimId));
    assert.ok(ownerClaims.body.items.some(item => item.claimId === foundPost.competingClaimId));

    const strangerDecision = await apiRequest(`/posts/${foundPost.postId}/claims/${foundPost.claimId}/decisions`, {
      method: 'POST', token: stranger.token, body: { decision: 'approve' },
    });
    assert.equal(strangerDecision.status, 404);

    const approved = await apiRequest(`/posts/${foundPost.postId}/claims/${foundPost.claimId}/decisions`, {
      method: 'POST', token: owner.token, body: { decision: 'approve' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.status, 'approved');
    assert.ok(approved.body.conversationId);
    foundPost.conversationId = approved.body.conversationId;

    const competingAfterApproval = await apiRequest(`/posts/${foundPost.postId}/claims/${foundPost.competingClaimId}`, { token: stranger.token });
    assert.equal(competingAfterApproval.status, 200);
    assert.equal(competingAfterApproval.body.status, 'pending');

    const verificationForOwner = await apiRequest(`/conversations/${foundPost.conversationId}/verification`, { token: owner.token });
    assert.equal(verificationForOwner.status, 200);
    assert.equal(verificationForOwner.body.state, 'available');
    assert.equal(verificationForOwner.body.pairs.length, 1);
    assert.equal(verificationForOwner.body.pairs[0].answerText, 'Móc khóa có hình chiếc lá màu đỏ.');

    const claimantCanReadClaim = await apiRequest(`/posts/${foundPost.postId}/claims/${foundPost.claimId}`, { token: claimant.token });
    assert.equal(claimantCanReadClaim.status, 200);
    const strangerCannotReadClaim = await apiRequest(`/posts/${foundPost.postId}/claims/${foundPost.claimId}`, { token: stranger.token });
    assert.equal(strangerCannotReadClaim.status, 404);

    const strangerConversation = await apiRequest(`/conversations/${foundPost.conversationId}`, { token: stranger.token });
    assert.equal(strangerConversation.status, 404);
  });

  await t.test('supports participant chat and preserves messages after successful handover', async () => {
    const { rows: [messagesBeforeInvalidRequests] } = await adminPool.query(
      'SELECT count(*)::int AS count FROM public.conversation_messages WHERE conversation_id = $1',
      [foundPost.conversationId]);

    const blankMessage = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, {
      method: 'POST', token: claimant.token, body: { text: '   ' },
    });
    assert.equal(blankMessage.status, 400);

    const oversizedMessage = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, {
      method: 'POST', token: claimant.token, body: { text: 'x'.repeat(2001) },
    });
    assert.equal(oversizedMessage.status, 400);

    const { rows: [messagesAfterInvalidRequests] } = await adminPool.query(
      'SELECT count(*)::int AS count FROM public.conversation_messages WHERE conversation_id = $1',
      [foundPost.conversationId]);
    assert.equal(messagesAfterInvalidRequests.count, messagesBeforeInvalidRequests.count,
      'invalid message requests must not persist message rows');

    const sent = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, {
      method: 'POST', token: claimant.token, body: { text: 'Mình có thể nhận đồ tại thư viện.' },
    });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.text, 'Mình có thể nhận đồ tại thư viện.');
    assert.equal(sent.body.senderId, claimant.accountId);
    const messageId = sent.body.messageId;

    const messageDetail = await apiRequest(`/conversations/${foundPost.conversationId}/messages/${messageId}`, { token: owner.token });
    assert.equal(messageDetail.status, 200);
    assert.equal(messageDetail.body.text, sent.body.text);
    const strangerMessageDetail = await apiRequest(`/conversations/${foundPost.conversationId}/messages/${messageId}`, { token: stranger.token });
    assert.equal(strangerMessageDetail.status, 404);

    const messagesForOwner = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, { token: owner.token });
    assert.equal(messagesForOwner.status, 200);
    assert.ok(messagesForOwner.body.items.some(item => item.messageId === messageId));

    const strangerMessages = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, { token: stranger.token });
    assert.equal(strangerMessages.status, 404);

    const handoverPath = `/conversations/${foundPost.conversationId}/handover-agreement`;
    const ownership = await apiRequest(handoverPath, {
      method: 'PUT', token: claimant.token, body: { step: 'identify' },
    });
    assert.equal(ownership.status, 200);
    assert.equal(ownership.body.handoverStage, 'awaitFinder');

    const ownerAgreement = await apiRequest(handoverPath, {
      method: 'PUT', token: owner.token, body: { step: 'agreeToReturn' },
    });
    assert.equal(ownerAgreement.status, 200);
    assert.equal(ownerAgreement.body.handoverStage, 'awaitReceipt');
    const competingAfterHandover = await apiRequest(
      `/posts/${foundPost.postId}/claims/${foundPost.competingClaimId}`, { token: stranger.token });
    assert.equal(competingAfterHandover.status, 200);
    assert.equal(competingAfterHandover.body.status, 'superseded');

    const receipt = await apiRequest(handoverPath, {
      method: 'PUT', token: claimant.token, body: { step: 'confirmReceipt' },
    });
    assert.equal(receipt.status, 200);
    assert.equal(receipt.body.handoverCompleted, true);
    assert.equal(receipt.body.mode, 'readOnly');

    const ownerPost = await apiRequest(`/me/posts/${foundPost.postId}`, { token: owner.token });
    assert.equal(ownerPost.status, 200);
    assert.equal(ownerPost.body.status, 'returned');

    const { rows: [handoverState] } = await adminPool.query(`
      SELECT p.status AS post_status, r.status AS return_status
      FROM public.posts p JOIN public.post_returns r ON r.post_id = p.post_id
      WHERE p.post_id = $1 AND r.interaction_id = $2`, [foundPost.postId, foundPost.claimId]);
    assert.equal(handoverState.post_status, 'returned');
    assert.equal(handoverState.return_status, 'confirmed');

    const noLongerPublic = await apiRequest(`/posts/${foundPost.postId}`);
    assert.equal(noLongerPublic.status, 404);

    const repeatedAgreement = await apiRequest(handoverPath, {
      method: 'PUT', token: claimant.token, body: { step: 'confirmReceipt' },
    });
    assert.equal(repeatedAgreement.status, 200);
    assert.equal(repeatedAgreement.body.handoverCompleted, true);

    const postHandoverMessage = await apiRequest(`/conversations/${foundPost.conversationId}/messages`, {
      method: 'POST', token: claimant.token, body: { text: 'Cảm ơn bạn đã trao trả đồ.' },
    });
    assert.equal(postHandoverMessage.status, 409);
    const preservedMessage = await apiRequest(
      `/conversations/${foundPost.conversationId}/messages/${messageId}`, { token: owner.token });
    assert.equal(preservedMessage.status, 200);
    assert.equal(preservedMessage.body.text, sent.body.text);
  });

  await t.test('cancels a match without closing the post and allows a new claimant', async () => {
    secondFoundPost = await createFoundPost(owner, 'cancellation');
    const questions = await apiRequest(`/posts/${secondFoundPost.postId}/claim-questions`, { token: claimant.token });
    const questionId = questions.body.questions[0].questionId;

    const claim = await apiRequest(`/posts/${secondFoundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId, answer: 'Móc khóa có hình chiếc lá màu đỏ.' }] },
    });
    assert.equal(claim.status, 201);
    const decision = await apiRequest(`/posts/${secondFoundPost.postId}/claims/${claim.body.claimId}/decisions`, {
      method: 'POST', token: owner.token, body: { decision: 'approve' },
    });
    assert.equal(decision.status, 200);
    const conversationId = decision.body.conversationId;

    const cancelled = await apiRequest(`/conversations/${conversationId}/match-cancellation`, {
      method: 'PUT', token: owner.token,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.mode, 'readOnly');
    assert.equal(cancelled.body.readOnlyReason, 'matchCancelled');

    const postAfterCancel = await apiRequest(`/me/posts/${secondFoundPost.postId}`, { token: owner.token });
    assert.equal(postAfterCancel.status, 200);
    assert.equal(postAfterCancel.body.status, 'open');

    const { rows: [cancelledState] } = await adminPool.query(`
      SELECT i.status AS interaction_status, c.match_cancelled_at
      FROM public.claim_conversations c
      JOIN public.post_interactions i ON i.interaction_kind = 'claim'
        AND i.interaction_id = c.claim_id AND i.post_id = c.post_id
      WHERE c.conversation_id = $1`, [conversationId]);
    assert.equal(cancelledState.interaction_status, 'withdrawn');
    assert.ok(cancelledState.match_cancelled_at);

    const blockedMessage = await apiRequest(`/conversations/${conversationId}/messages`, {
      method: 'POST', token: claimant.token, body: { text: 'Tin nhắn sau khi hủy ghép cặp.' },
    });
    assert.equal(blockedMessage.status, 409);

    const reopenedQuestions = await apiRequest(`/posts/${secondFoundPost.postId}/claim-questions`, { token: stranger.token });
    assert.equal(reopenedQuestions.status, 200);
    const newClaim = await apiRequest(`/posts/${secondFoundPost.postId}/claims`, {
      method: 'POST', token: stranger.token,
      body: { answers: [{ questionId: reopenedQuestions.body.questions[0].questionId, answer: 'Móc khóa hình chiếc lá đỏ.' }] },
    });
    assert.equal(newClaim.status, 201);
    assert.equal(newClaim.body.status, 'pending');
  });

  await t.test('rejects a claim without closing the Found post and permits a later claimant', async () => {
    rejectedFoundPost = await createFoundPost(owner, 'rejection');
    const questions = await apiRequest(`/posts/${rejectedFoundPost.postId}/claim-questions`, { token: stranger.token });
    const rejectionClaim = await apiRequest(`/posts/${rejectedFoundPost.postId}/claims`, {
      method: 'POST', token: stranger.token,
      body: { answers: [{ questionId: questions.body.questions[0].questionId, answer: 'Vật có móc kim loại.' }] },
    });
    assert.equal(rejectionClaim.status, 201);

    const rejected = await apiRequest(`/posts/${rejectedFoundPost.postId}/claims/${rejectionClaim.body.claimId}/decisions`, {
      method: 'POST', token: owner.token, body: { decision: 'reject' },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.status, 'rejected');
    assert.equal(rejected.body.conversationId, null);

    const postAfterRejection = await apiRequest(`/me/posts/${rejectedFoundPost.postId}`, { token: owner.token });
    assert.equal(postAfterRejection.status, 200);
    assert.equal(postAfterRejection.body.status, 'open');

    const nextQuestions = await apiRequest(`/posts/${rejectedFoundPost.postId}/claim-questions`, { token: claimant.token });
    assert.equal(nextQuestions.status, 200);
    const laterClaim = await apiRequest(`/posts/${rejectedFoundPost.postId}/claims`, {
      method: 'POST', token: claimant.token,
      body: { answers: [{ questionId: nextQuestions.body.questions[0].questionId, answer: 'Tôi nhớ vật có một móc kim loại.' }] },
    });
    assert.equal(laterClaim.status, 201);
    assert.equal(laterClaim.body.status, 'pending');
  });

  await t.test('publishes eligible semantic suggestions from the background worker', async () => {
    const firstHigh = await createFoundPost(claimant, 'matching-high-first');
    const secondHigh = await createFoundPost(claimant, 'matching-high-second');
    const lower = await createFoundPost(claimant, 'matching-lower');
    const belowThreshold = await createFoundPost(claimant, 'matching-below-threshold');
    matchingScores.set(firstHigh.postId, 0.98);
    matchingScores.set(secondHigh.postId, 0.98);
    matchingScores.set(lower.postId, 0.90);
    matchingScores.set(belowThreshold.postId, 0.75);

    // Publish after provisioning every candidate so the Lost job can evaluate the whole gallery.
    const matchingLost = await createLostPost(owner);
    const suggestionsPath = `/me/posts/${matchingLost.postId}/match-suggestions`;
    const deadline = Date.now() + 15_000;
    let suggestions;
    do {
      suggestions = await apiRequest(suggestionsPath, { token: owner.token });
      assert.equal(suggestions.status, 200);
      assert.equal(suggestions.body.strategy, 'semantic');
      assert.equal(suggestions.body.state, 'ready');
      if (suggestions.body.items.length >= 3) break;
      await delay(200);
    } while (Date.now() < deadline);

    const expected = [firstHigh, secondHigh, lower].map(({ postId, title }) => ({ postId, title }));
    assert.deepEqual(new Set(suggestions.body.items), new Set(expected));
    assert.equal(suggestions.body.items.length, expected.length);
  });

  await t.test('resets a password through OTP and revokes the previous session', async () => {
    const resetRequest = await apiRequest('/password-reset-requests', {
      method: 'POST', body: { email: claimant.email },
    });
    assert.equal(resetRequest.status, 202);

    const resetCode = await readOutboxCode(claimant.email, 'passwordReset');
    const newPassword = 'New-Secure-Phrase-2026!';
    const reset = await apiRequest('/password-resets', {
      method: 'POST', body: { email: claimant.email, code: resetCode, newPassword },
    });
    assert.equal(reset.status, 204);

    await assertPasswordChanged(claimant, newPassword);
  });

  await t.test('resets a password with a single-use grant and revokes the previous session', async () => {
    const account = await createVerifiedUser('reset-grant');
    const resetRequest = await apiRequest('/password-reset-requests', {
      method: 'POST', body: { email: account.email },
    });
    assert.equal(resetRequest.status, 202);

    const code = await readOutboxCode(account.email, 'passwordReset');
    const verification = await apiRequest('/password-reset-verifications', {
      method: 'POST', body: { email: account.email, code },
    });
    assert.equal(verification.status, 200);
    assert.match(verification.body.token, /^[A-Za-z0-9_-]{43}$/);

    const token = verification.body.token;
    const newPassword = 'Grant-Reset-Phrase-2026!';
    const reset = await apiRequest('/password-resets', {
      method: 'POST', body: { token, newPassword },
    });
    assert.equal(reset.status, 204);

    const reusedGrant = await apiRequest('/password-resets', {
      method: 'POST', body: { token, newPassword: 'Reused-Grant-Phrase-2026!' },
    });
    assert.equal(reusedGrant.status, 410);
    assert.equal(reusedGrant.body.code, 'LINK_NO_LONGER_VALID');
    await assertPasswordChanged(account, newPassword);
  });

  await t.test('revokes sessions and prevents subsequent protected access', async () => {
    const logout = await apiRequest('/auth/sessions/current', { method: 'DELETE', token: stranger.token });
    assert.equal(logout.status, 204);
    const revoked = await apiRequest('/auth/sessions/current', { token: stranger.token });
    assert.equal(revoked.status, 401);
    const protectedAfterLogout = await apiRequest('/me/posts', { token: stranger.token });
    assert.equal(protectedAfterLogout.status, 401);
  });
});
