import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
const area = 'test-uc11-' + randomUUID();
const id = suffix => area + '-' + suffix;

function sql(statement) {
  execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-X', '-U', 'campus_admin', '-d', 'campus', '-v', 'ON_ERROR_STOP=1'], {
    input: statement,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
}

async function read(path, status) {
  const response = await fetch(gateway + '/api/v1/posts' + path, { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}

async function page(query, expected, status = 200) {
  const result = await read('?' + new URLSearchParams({ areaId: area, ...query }), status);
  if (status === 200) assert.deepEqual(result.items.map(post => post.postId), expected.map(id));
  return result;
}

const fixture = [
  ['a', 'found', 'open', 'visible'],
  ['b', 'found', 'open', 'visible'],
  ['c', 'found', 'open', 'visible'],
  ['lost', 'lost', 'open', 'visible'],
  ['pending', 'found', 'pendingReturnConfirmation', 'visible'],
  ['closed', 'found', 'closed', 'visible'],
  ['returned', 'found', 'returned', 'visible'],
  ['hidden', 'found', 'open', 'hidden'],
  ['removed', 'found', 'open', 'removed'],
];

try {
  sql(`
    INSERT INTO public.posts (
      post_id, type, title, description, category_id, area_id, occurred_at, published_at,
      status, visibility, author_display_name, share_url, custody
    ) VALUES ${fixture.map(([suffix, type, status, visibility]) =>
      `('${id(suffix)}', '${type}', 'UC-11 synthetic item', 'Synthetic public description.', 'keys', '${area}',
       '2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z', '${status}', '${visibility}', 'Synthetic author',
       'https://example.test/posts/${id(suffix)}', ${type === 'found' ? "'heldByFinder'" : 'NULL'})`).join(',')};`);
  const query = { type: 'found', limit: '1' };
  const first = await page(query, ['c']);
  assert.ok(first.nextCursor);
  assert.deepEqual(first.items[0].photos, []);
  assert.equal(first.items[0].author.displayName, 'Synthetic author');
  const second = await page({ ...query, cursor: first.nextCursor }, ['b']);
  assert.ok(second.nextCursor);
  assert.equal((await page({ ...query, cursor: second.nextCursor }, ['a'])).nextCursor, null);
  assert.equal((await page({ limit: '1', cursor: first.nextCursor }, [], 400)).code, 'INVALID_REQUEST');
  await page({ type: 'lost' }, ['lost']);
  await page({}, ['lost', 'c', 'b', 'a']);

  assert.equal((await read('/' + id('b'), 200)).postId, id('b'));
  sql(`UPDATE public.posts SET visibility = 'hidden' WHERE post_id = '${id('b')}';`);
  assert.equal((await page({ ...query, cursor: first.nextCursor }, ['a'])).nextCursor, null);
  assert.equal((await read('/' + id('b'), 404)).code, 'RESOURCE_NOT_FOUND');
  sql(`UPDATE public.posts SET status = 'closed' WHERE area_id = '${area}' AND type = 'found';`);
  assert.deepEqual(await page(query, []), { items: [], nextCursor: null });
  console.log('UC-11 Core: filtered pages, tied timestamps, cursor scope, empty state and current public detail verified.');
} finally {
  sql(`DELETE FROM public.posts WHERE area_id = '${area}';`);
}
