import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const mailbox = `http://127.0.0.1:${process.env.LF_MAILBOX_PORT ?? '8025'}`;
const run = randomUUID();
const area = 'uc12-' + run;
const keyword = 'sample-key-' + run.slice(0, 8);
const privateNote = 'finder-note-' + run.slice(0, 8);
const email = area + '@example.test';
const password = 'Uc12Synthetic' + randomBytes(12).toString('hex');
const id = suffix => area + '-' + suffix;

function compose(args, options) {
  return execFileSync('docker', ['compose', ...args], { encoding: 'utf8', ...options });
}

function sql(statement) {
  return compose(['exec', '-T', 'db', 'psql', '-XAt', '-U', 'campus_admin', '-d', 'campus', '-v', 'ON_ERROR_STOP=1'],
    { input: statement }).trim();
}

async function read(path, expected, token) {
  const response = await fetch(gateway + '/api/v1/posts' + path, {
    signal: AbortSignal.timeout(5000),
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  assert.equal(response.status, expected);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (expected !== 200) assert.match(response.headers.get('content-type'), /^application\/problem\+json\b/);
  return response.json();
}

async function page(query, expected, { token, status = 200 } = {}) {
  const result = await read('?' + new URLSearchParams({ areaId: area, ...query }), status, token);
  if (status === 200) assert.deepEqual(result.items.map(item => item.postId), expected.map(id));
  return result;
}

async function post(path, body) {
  return fetch(gateway + '/api/v1/' + path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
}

async function memberToken() {
  assert.equal((await post('accounts', { email, password })).status, 202);
  for (let attempt = 0; attempt < 30; attempt++) {
    const index = await (await fetch(mailbox + '/api/v1/messages', { signal: AbortSignal.timeout(5000) })).json();
    const message = index.messages.find(item => item.To.some(to => to.Address === email));
    if (message) {
      const body = await (await fetch(mailbox + '/api/v1/message/' + message.ID,
        { signal: AbortSignal.timeout(5000) })).json();
      const token = body.Text.match(/#token=([a-zA-Z0-9_-]{43})/)?.[1];
      assert.ok(token, 'Expected a verification link');
      assert.equal((await post('email-verifications', { token })).status, 204);
      const session = await post('auth/sessions', { email, password });
      assert.equal(session.status, 200);
      return (await session.json()).accessToken;
    }
    await delay(400);
  }
  assert.fail('Synthetic verification email was not delivered');
}

const fixtures = [
  ['title', 'found', 'open', 'visible', '2026-11-30T17:00:00Z', keyword, 'Ordinary public description.'],
  ['body', 'found', 'open', 'visible', '2026-12-01T16:59:59.999Z', 'Synthetic found bag', 'Public ' + keyword + ' description.'],
  ['before', 'found', 'open', 'visible', '2026-11-30T16:59:59.999Z', keyword, 'Before range public description.'],
  ['after', 'found', 'open', 'visible', '2026-12-01T17:00:00Z', keyword, 'After range public description.'],
  ['private', 'found', 'open', 'visible', '2026-12-01T01:00:00Z', 'Synthetic found book', 'Ordinary public description.'],
  ...[
    ['lost', 'lost', 'open', 'visible'], ['pending', 'found', 'pendingReturnConfirmation', 'visible'],
    ['closed', 'found', 'closed', 'visible'], ['returned', 'found', 'returned', 'visible'],
    ['hidden', 'found', 'open', 'hidden'], ['removed', 'found', 'open', 'removed'],
  ].map(([suffix, type, status, visibility]) =>
    [suffix, type, status, visibility, '2026-12-01T01:00:00Z', keyword, 'Synthetic public description.']),
];

try {
  const token = await memberToken();
  assert.ok(token);
  sql(`
    INSERT INTO public.posts (
      post_id, type, title, description, category_id, area_id, occurred_at, published_at,
      status, visibility, author_display_name, share_url, custody
    ) VALUES ${fixtures.map(([suffix, type, status, visibility, occurred, title, description]) =>
      `('${id(suffix)}', '${type}', '${title}', '${description}', 'keys', '${area}', '${occurred}',
        '2026-12-03T00:00:00Z', '${status}', '${visibility}', 'Synthetic author',
        'https://example.test/posts/${id(suffix)}', ${type === 'found' ? "'heldByFinder'" : 'NULL'})`).join(',')};
    INSERT INTO public.post_drafts (draft_id, account_id, type, title, description, category_id,
      occurred_at, custody, private_note, published_post_id)
    SELECT '${run}', account_id, 'found', 'Synthetic found book', 'Ordinary public description.', 'keys',
      '2026-12-01T01:00:00Z', 'heldByFinder', '${privateNote}', '${id('private')}'
    FROM public.identity_accounts WHERE email_normalized = '${email}';`);
  assert.equal(sql(`SELECT private_note FROM public.post_drafts WHERE draft_id = '${run}';`), privateNote);
  const snapshot = () => sql(`SELECT row_to_json(posts) FROM public.posts WHERE area_id = '${area}' ORDER BY post_id;`);
  const before = snapshot();
  const dates = { from: '2026-12-01T00:00:00+07:00', to: '2026-12-02T00:00:00+07:00' };
  const query = { type: 'found', q: keyword.toUpperCase(), ...dates };
  const expected = ['title', 'body'];
  const guest = await page(query, expected);
  assert.deepEqual(await page(query, expected, { token }), guest);
  assert.deepEqual(await page({ type: 'found', q: privateNote }, []), { items: [], nextCursor: null });
  assert.deepEqual(await page({ ...query, from: dates.to, to: dates.from }, [], { status: 400 }).then(body => body.code),
    'INVALID_REQUEST');
  await page({ type: 'found', ...dates }, ['title', 'private', 'body']);
  await page({ type: 'found', q: keyword }, ['title', 'body', 'before', 'after']);
  await page({ type: 'found' }, ['title', 'private', 'body', 'before', 'after']);
  compose(['exec', '-T', 'mock', 'node', 'validate-posts.mjs', ...expected.map(id)], { input: JSON.stringify(guest) });

  const paging = { ...query, categoryId: 'keys', sort: 'newest', limit: '1' };
  const first = await page(paging, ['title']);
  assert.ok(first.nextCursor);
  const next = { ...paging, cursor: first.nextCursor };
  assert.equal((await page(next, ['body'], { token })).nextCursor, null);
  for (const override of [
    { q: 'other-key' }, { type: 'lost' }, { categoryId: 'wallets' }, { areaId: 'library' },
    { from: '2026-12-01T01:00:00+07:00' }, { to: '2026-12-02T01:00:00+07:00' },
    { sort: 'oldest' }, { limit: '2' },
  ]) assert.equal((await page({ ...next, ...override }, [], { status: 400 })).code, 'INVALID_REQUEST');
  assert.equal((await read('/' + id('body'), 200, token)).postId, id('body'));
  assert.equal(snapshot(), before);

  sql(`UPDATE public.posts SET visibility = 'hidden' WHERE post_id = '${id('body')}';`);
  assert.deepEqual(await page(next, []), { items: [], nextCursor: null });
  assert.equal((await read('/' + id('body'), 404)).code, 'RESOURCE_NOT_FOUND');
  const logs = compose(['logs', '--no-color', '--since', '5m', 'nginx', 'core']);
  assert.match(logs, /GET \/api\/v1\/posts 200 /);
  for (const value of [token, first.nextCursor, keyword, privateNote]) {
    assert.ok(!logs.toLowerCase().includes(value.toLowerCase()), 'Unexpected UC-12 value in HTTP logs');
  }
  console.log('UC-12 Core: guest/member parity, public fields, date boundaries, cursor scope, empty results, read-only behavior, and HTTP logs verified.');
} finally {
  sql(`DELETE FROM public.post_drafts WHERE draft_id = '${run}';
       DELETE FROM public.posts WHERE area_id = '${area}';`);
}
