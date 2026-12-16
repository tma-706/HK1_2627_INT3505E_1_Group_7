import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { hashPassword } from '../../apps/core/dist/modules/identity/credentials.js';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';

const require = createRequire(new URL('../../apps/core/package.json', import.meta.url));
const { Pool } = require('pg');
const [command, state, listenHost] = process.argv.slice(2);
const core = 'http://127.0.0.1:14080';
const password = 'Run2Demo2026';
const categoryId = 'backpack';
const { latitude, longitude } = sampleCampusGeo.camera;
const point = { latitude, longitude };
const occurredAt = new Date(Date.now() - 3600000).toISOString();

if (command === 'https') {
  const server = createServer({
    cert: readFileSync(state + '/localhost.crt'),
    key: readFileSync(state + '/localhost.key'),
  }, (incoming, outgoing) => {
    const upstream = httpRequest(core + incoming.url, { method: incoming.method, headers: incoming.headers }, response => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (outgoing.headersSent) return outgoing.destroy();
      outgoing.writeHead(502).end();
    });
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.listen(45933, listenHost ?? '127.0.0.1');
} else if (command === 'seed') {
  const db = new Pool({
    host: '127.0.0.1', port: 15478, user: 'campus_admin', database: 'campus',
    password: process.env.LF_DEMO_ADMIN_PASSWORD, connectionTimeoutMillis: 3000,
  });

  async function call(token, method, path, body, expected = 200) {
    const response = await fetch(core + '/api/v1/' + path, {
      method,
      headers: {
        ...(token && { authorization: 'Bearer ' + token }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const result = await response.json();
    assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(result));
    return result;
  }

  async function publishFound(token, title, privateNote) {
    const description = '';
    const draft = await call(token, 'POST', 'post-drafts', {
      type: 'found', title, description, privateNote, categoryId, occurredAt, custody: 'heldByFinder',
      location: { kind: 'point', point },
    }, 201);
    const path = 'post-drafts/' + draft.draftId;
    const uploadId = 'post-' + randomUUID();
    const testPhotoHash = createHash('sha256').update(uploadId).digest('hex');
    // Matching uses text. Seed the ready-photo prerequisite in the disposable demo database.
    await db.query(`INSERT INTO draft_photo_uploads
      (upload_id, draft_id, idempotency_key, content_type, size_bytes, sha256, form_fields,
       upload_expires_at, confirmation_expires_at, status, source_version, rendition_key, public_clues)
      VALUES ($1,$2,$3,'image/png',1,$4,'{}',now()+interval '1 hour',now()+interval '2 hours','ready','demo-v1',$5,'{}')`,
    [uploadId, draft.draftId, randomUUID(), testPhotoHash, 'run2-demo/' + uploadId]);
    await call(token, 'PATCH', path, { photoUploadIds: [uploadId] });
    await call(token, 'PUT', path + '/verification-questions', { questions: ['Bên trong túi có đặc điểm gì?'] });
    const review = await call(token, 'POST', path + '/text-redaction-reviews', { title, description }, 201);
    return call(token, 'POST', path + '/publications', { textReviewId: review.reviewId }, 201);
  }

  async function publishLost(token, title, text) {
    const draft = await call(token, 'POST', 'post-drafts', {
      type: 'lost', title, description: text, categoryId, occurredAt,
      location: { kind: 'circle', center: point, radiusM: 30 },
    }, 201);
    return call(token, 'POST', 'post-drafts/' + draft.draftId + '/publications', {}, 201);
  }

  const suggestions = post => 'me/posts/' + post.postId + '/match-suggestions';
  async function readSuggestions(token, post) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call(token, 'GET', suggestions(post));
      } catch (error) {
        if (attempt === 3 || error.code !== 'ERR_ASSERTION' || error.actual !== 503) throw error;
        await delay(1500);
      }
    }
  }
  try {
    const hash = await hashPassword(password);
    const [owner, finder] = await Promise.all(['run2demo@example.test', 'run2finder@example.test'].map(async email => {
      await db.query('INSERT INTO identity_accounts (account_id,email_normalized,password_hash,verified_at) VALUES ($1,$2,$3,now())',
        [randomUUID(), email, hash]);
      return (await call(null, 'POST', 'auth/sessions', { email, password })).accessToken;
    }));
    const correct = await publishFound(finder, 'Balo xanh navy',
      'Cặp đi học màu xanh navy, có miếng dán cá voi ở mặt trước.');
    await publishFound(finder, 'Balo đỏ đô', 'Hai ngăn, có vệt mực đen.');
    const missed = await publishLost(owner, 'Tìm balo cam Quechua',
      'Mất balo cam hiệu Quechua, phía sau có lưới đen và miếng phản quang hình tam giác.');
    const lost = await publishLost(owner, 'Tìm balo xanh navy',
      'Có ai thấy cặp đi học màu xanh navy, có miếng dán cá voi ở mặt trước ko ạ?');

    const matched = await readSuggestions(owner, lost);
    assert.equal(matched.strategy, 'semantic');
    assert.equal(matched.state, 'ready');
    assert.equal(matched.items[0].postId, correct.postId);
    assert.ok(matched.items[0].score >= 0.88);
    const weak = await readSuggestions(owner, missed);
    assert.equal(weak.state, 'ready');
    assert.ok(weak.items[0].score < matched.items[0].score);
    await call(null, 'GET', suggestions(lost), undefined, 401);
    await call(finder, 'GET', suggestions(lost), undefined, 404);

    await db.query("UPDATE posts SET visibility='hidden' WHERE post_id=$1", [correct.postId]);
    try {
      const hidden = await readSuggestions(owner, lost);
      assert.equal(hidden.state, 'ready');
      assert.ok(!hidden.items.some(item => item.postId === correct.postId));
    } finally {
      await db.query("UPDATE posts SET visibility='visible' WHERE post_id=$1", [correct.postId]);
    }
    writeFileSync(state + '/checks.json', JSON.stringify({ matched, weak,
      access: { anonymous: 401, otherOwner: 404 }, hidden: true }, null, 2) + '\n');
    console.log('API demo OK. Điểm xếp hạng:', matched.items[0].score);
  } finally {
    await db.end();
  }
} else {
  throw new Error('Expected https or seed');
}
