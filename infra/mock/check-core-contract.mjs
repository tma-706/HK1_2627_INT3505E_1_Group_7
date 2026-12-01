import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const [bundle] = process.argv.slice(2);
assert.ok(bundle, 'Usage: node infra/mock/check-core-contract.mjs <bundled-openapi.json>');
const spec = JSON.parse(readFileSync(bundle, 'utf8'));
const origin = process.env.LF_CONTRACT_CORE_URL ?? 'http://127.0.0.1:4010';
const api = new URL(spec.servers[0].url, origin).pathname.replace(/\/$/, '');
const ajv = new Ajv2020({ allErrors: true, strictTypes: false });
addFormats(ajv);
ajv.addKeyword({ keyword: 'components', schemaType: 'object', valid: true });
// OpenAPI schemas can carry the singular example annotation alongside JSON Schema keywords.
ajv.addKeyword({ keyword: 'example', valid: true });

const operations = new Map();
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    if (operation.operationId) operations.set(operation.operationId, { path, method, operation });
  }
}

function resolve(value) {
  if (!value.$ref) return value;
  assert.ok(value.$ref.startsWith('#/'), 'Expected a reference inside the OpenAPI bundle');
  return value.$ref.slice(2).split('/').reduce(
    (node, key) => node[key.replaceAll('~1', '/').replaceAll('~0', '~')], spec,
  );
}

function validate(schema, value, label) {
  const check = ajv.compile({ ...schema, components: spec.components });
  assert.ok(check(value), label + ': ' + ajv.errorsText(check.errors));
}

async function call(id, status, { params = {}, query = {}, body, token } = {}) {
  const { path, method, operation } = operations.get(id);
  const expanded = path.replace(/\{([^}]+)\}/g, (_, name) => {
    assert.ok(params[name], id + ': missing path parameter ' + name);
    return encodeURIComponent(params[name]);
  });
  const url = new URL(api + expanded, origin);
  url.search = new URLSearchParams(query);
  const response = await fetch(url, {
    method: method.toUpperCase(),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const label = id + ' ' + status;
  assert.equal(response.status, status, label);
  assert.ok(operation.responses[status], label + ': missing from OpenAPI');
  const contract = resolve(operation.responses[status]);
  for (const [name, headerRef] of Object.entries(contract.headers ?? {})) {
    const header = resolve(headerRef);
    const value = response.headers.get(name);
    if (header.required) assert.notEqual(value, null, label + ': missing header ' + name);
    if (value !== null && header.schema) {
      const schema = resolve(header.schema);
      const number = ['integer', 'number'].includes(schema.type) && /^\d+$/.test(value);
      validate(header.schema, number ? Number(value) : value, label + ' header ' + name);
    }
  }
  const text = await response.text();
  if (!contract.content) {
    assert.equal(text.length, 0, label + ': expected no response body');
    console.log(label);
    return;
  }
  const media = response.headers.get('content-type')?.split(';')[0];
  assert.ok(contract.content[media]?.schema, label + ': unexpected content type ' + media);
  const dto = JSON.parse(text);
  validate(contract.content[media].schema, dto, label);
  console.log(label);
  return dto;
}

const runId = randomUUID();
const credentials = { email: 'contract-' + runId + '@example.test', password: 'Synthetic contract password 123' };
const receipt = await call('registerAccount', 202, { body: credentials });
await call('getEmailRequestStatus', 200, { params: { requestId: receipt.requestId } });
await call('registerAccount', 400, { body: { ...credentials, email: 'invalid' } });
await call('createPasswordSession', 403, { body: credentials });
await call('requestPasswordReset', 202, { body: { email: credentials.email } });

// Activate the test account in the disposable database so this suite can run without the email worker.
const adminPassword = process.env.LF_CONTRACT_ADMIN_PASSWORD;
assert.ok(adminPassword, 'LF_CONTRACT_ADMIN_PASSWORD is required for the disposable database fixture');
const require = createRequire(new URL('../../apps/core/package.json', import.meta.url));
const { Client } = require('pg');
const admin = new Client({ user: 'campus_admin', password: adminPassword });
await admin.connect();
try {
  const result = await admin.query(
    'UPDATE public.identity_accounts SET verified_at = now() WHERE email_normalized = $1',
    [credentials.email],
  );
  assert.equal(result.rowCount, 1);
} finally {
  await admin.end();
}

const { accessToken: token } = await call('createPasswordSession', 200, { body: credentials });
await call('getCurrentSession', 200, { token });
await call('getMyProfile', 200, { token });
await call('updateMyProfile', 200, { token, body: { displayName: 'Người kiểm thử' } });

const occurredAt = '2026-12-01T10:00:00Z';
const point = { latitude: 21.037, longitude: 105.782 };
const lost = await call('createPostDraft', 201, {
  token, body: {
    type: 'lost', title: 'Báo mất ví', description: 'Một chiếc ví bị mất trong khuôn viên.', occurredAt,
    location: { kind: 'circle', center: point, radiusM: 60 },
  },
});
const lostPost = await call('publishPostDraft', 201, { token, params: { draftId: lost.draftId }, body: {} });
assert.equal(lostPost.type, 'lost');

// Use a letter-only marker so the public text redactor keeps the search fixture.
const keyword = 'kiemthu' + runId.replaceAll('-', '').replace(/[0-9]/g, digit => 'abcdefghij'[digit]);
const fields = {
  type: 'found', title: 'Ví tìm thấy ' + keyword, description: 'Một chiếc ví được tìm thấy trong khuôn viên.',
  occurredAt, location: { kind: 'point', point }, custody: 'heldByFinder',
};
const { draftId } = await call('createPostDraft', 201, { token, body: fields });
const params = { draftId };
await call('getMyPostDraft', 401, { params });
await call('setDraftVerificationQuestions', 400, { token, params, body: { questions: [] } });
await call('setDraftVerificationQuestions', 200, { token, params, body: { questions: ['Ví có dấu hiệu riêng nào?'] } });
const { reviewId } = await call('createDraftTextRedactionReview', 201, {
  token, params, body: { title: fields.title, description: fields.description },
});
const found = await call('publishPostDraft', 201, { token, params, body: { textReviewId: reviewId } });
const post = { postId: found.postId };
await call('getPostVerificationQuestions', 200, { token, params: post });
await call('getPublicPost', 200, { params: post });
await call('getPublicPost', 404, { params: { postId: 'missing-' + runId } });
await call('getMyPost', 200, { token, params: { postId: lostPost.postId } });
await call('getMyPostLocation', 200, { token, params: post });
await call('listMyPosts', 200, { token });

const first = await call('listPublicPosts', 200, { query: { type: 'found', limit: 1 } });
assert.ok(first.nextCursor, 'Expected a cursor from the public fixtures');
await call('listPublicPosts', 200, { query: { type: 'found', limit: 1, cursor: first.nextCursor } });
await call('listPublicPosts', 400, { query: { type: 'found', limit: 2, cursor: first.nextCursor } });
const search = await call('listPublicPosts', 200, { query: { type: 'found', q: keyword } });
assert.deepEqual(search.items.map(item => item.postId), [found.postId]);
await call('revokeCurrentSession', 204, { token });
await call('getCurrentSession', 401, { token });
