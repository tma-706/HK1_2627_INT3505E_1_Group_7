import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { registerPosts } from '../apps/core/dist/modules/posts/feed.js';
import { registerMyPosts } from '../apps/core/dist/modules/posts/my-posts.js';
import { registerProfile } from '../apps/core/dist/modules/profile/routes.js';

const requireCore = createRequire(new URL('../apps/core/package.json', import.meta.url));
const Fastify = requireCore('fastify');
const origin = 'https://example.test';
const now = new Date('2026-12-02T00:00:00Z');
const token = 'a'.repeat(43);
const headers = { authorization: 'Bearer ' + token };
const post = {
  postId: 'found-post', type: 'found', title: 'Bình nước',
  description: 'Đồ được tìm thấy trong khuôn viên.', categoryId: 'uncategorized', areaId: 'campus',
  occurredAt: now, publishedAt: now, status: 'open', visibility: 'visible',
  custody: 'heldByFinder', author: { displayName: 'Thành viên' }, avatarPublicId: 'public-avatar',
  shareUrl: origin + '/posts/found-post',
};

function feedFixture(t, query) {
  const app = Fastify();
  t.after(() => app.close());
  registerPosts(app, { query }, 'unit-test-cursor', origin);
  return app;
}

test('UC11 public feed exposes only the public avatar URL and public image reference', async t => {
  const app = feedFixture(t, async (sql, values) => {
    if (sql.includes('public_post_renditions')) {
      assert.deepEqual(values, [[post.postId]]);
      return { rows: [{ post_id: post.postId, image_id: 'public-image' }] };
    }
    return { rows: [post] };
  });
  const response = await app.inject('/api/v1/posts?type=found');
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const page = response.json();
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items[0].author, { displayName: 'Thành viên', avatarUrl: origin + '/api/v1/avatars/public-avatar' });
  assert.deepEqual(page.items[0].photos, [{ imageId: 'public-image', url: origin + '/api/v1/posts/found-post/photos/public-image' }]);
  assert.equal(Object.hasOwn(page.items[0], 'avatarPublicId'), false);
});

test('UC11/12 cursor is bound to the query and advances using the last returned item', async t => {
  const positions = [];
  const app = feedFixture(t, async (sql, values) => {
    if (sql.includes('public_post_renditions')) return { rows: [] };
    positions.push(values.slice(6));
    return { rows: values[7] ? [{ ...post, postId: 'second' }] : [post, { ...post, postId: 'second' }] };
  });
  const query = '/api/v1/posts?type=found&limit=1&q=binh';
  const first = (await app.inject(query)).json();
  assert.deepEqual(first.items.map(item => item.postId), [post.postId]);
  assert.ok(first.nextCursor);
  const tail = '&cursor=' + encodeURIComponent(first.nextCursor);
  const second = (await app.inject(query + tail)).json();
  assert.deepEqual(second.items.map(item => item.postId), ['second']);
  assert.equal(second.nextCursor, null);
  for (const changed of [query.replace('q=binh', 'q=vi'), query.replace('limit=1', 'limit=2')]) {
    assert.equal((await app.inject(changed + tail)).statusCode, 400);
  }
  assert.deepEqual(positions, [[undefined, undefined, 2], [now.toISOString(), post.postId, 2]]);
});

test('UC12 normalizes equivalent time offsets and rejects a zero-length range before querying', async t => {
  const dateRanges = [];
  const app = feedFixture(t, async (_, values) => {
    dateRanges.push(values.slice(4, 6));
    return { rows: [] };
  });
  const query = (from, to) => '/api/v1/posts?' + new URLSearchParams({ type: 'found', from, to });
  const from = '2026-12-01T00:00:00+07:00';
  const to = '2026-12-02T00:00:00+07:00';
  assert.equal((await app.inject(query(from, to))).statusCode, 200);
  assert.equal((await app.inject(query(from, '2026-11-30T17:00:00Z'))).statusCode, 400);
  assert.deepEqual(dateRanges, [[new Date('2026-11-30T17:00:00Z'), new Date('2026-12-01T17:00:00Z')]]);
});

test('UC11/12 public feed maps storage failure to a no-store problem response', async t => {
  const app = feedFixture(t, async () => { throw new Error('synthetic dependency failure'); });
  const response = await app.inject('/api/v1/posts?type=found');
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['content-type'], 'application/problem+json; charset=utf-8');
  assert.equal(response.json().code, 'SERVICE_UNAVAILABLE');
});

function sessionFixture(client) {
  return {
    async withSession(sessionToken, _, operation) {
      if (!sessionToken) return { status: 'invalidSession' };
      const account = { account_id: sessionToken === token ? 'author' : 'other', email_normalized: 'member@example.test' };
      return { status: 'allowed', value: await operation(client, account, { expires_at: now }, now) };
    },
  };
}

test('UC08 cursor is scoped to the author and cannot be used with a changed filter', async t => {
  const app = Fastify();
  t.after(() => app.close());
  const { author, avatarPublicId, shareUrl, ...ownerPost } = post;
  let reads = 0;
  const client = { async query(sql) {
    if (sql.includes('public_post_renditions') || sql.includes('published_post_photos')) return { rows: [] };
    reads += 1;
    return { rows: [{ ...ownerPost, pendingCount: 3 }, { ...ownerPost, postId: 'second', pendingCount: 0 }] };
  } };
  await app.register(scope => registerMyPosts(scope, sessionFixture(client), 'unit-test-cursor', origin));
  const query = '/api/v1/me/posts?type=found&limit=1';
  const first = (await app.inject({ url: query, headers })).json();
  assert.deepEqual(first.items.map(item => [item.postId, item.newClaimCount, item.newResponseCount]),
    [[post.postId, 3, 0]]);
  assert.ok(first.nextCursor);
  const tail = '&cursor=' + encodeURIComponent(first.nextCursor);
  assert.equal((await app.inject({ url: query.replace('found', 'lost') + tail, headers })).statusCode, 400);
  assert.equal((await app.inject({ url: query + tail, headers: { authorization: 'Bearer ' + 'b'.repeat(43) } })).statusCode, 400);
  assert.equal(reads, 1);
});

test('UC04 profile update rejects invalid or contact-only display names before storage', async t => {
  const app = Fastify();
  t.after(() => app.close());
  const client = { async query() { assert.fail('Invalid profile patch must not query storage'); } };
  await app.register(scope => registerProfile(scope, sessionFixture(client), origin, 'unit-test-cursor'));
  for (const displayName of ['A', ' ', 'ộ'.repeat(51), 'test@example.test', '０９０１２３４５６７']) {
    const response = await app.inject({ method: 'PATCH', url: '/api/v1/me/profile', headers, payload: { displayName } });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().errors[0].code, 'INVALID_DISPLAY_NAME');
    assert.equal(response.headers['cache-control'], 'no-store');
  }
});
