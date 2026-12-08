import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { registerPosts } from '../../../apps/core/dist/modules/posts/feed.js';
import { registerPublicPostPhotos } from '../../../apps/core/dist/modules/posts/post-photos.js';
import { registerVerificationRoutes } from '../../../apps/core/dist/modules/posts/verification-routes.js';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const Fastify = requireCore('fastify');
const origin = 'https://gateway.example.test';
const detailPath = '/api/v1/posts/found-wallet';
const ownerToken = 'o'.repeat(43);
const memberToken = 'm'.repeat(43);
const authorization = token => token ? { authorization: `Bearer ${token}` } : {};

const publicFields = {
  postId: 'found-wallet', type: 'found', title: 'Ví xanh', description: 'Nhặt được một chiếc ví xanh.',
  categoryId: 'wallets', areaId: 'library', publicLocationLabel: 'Cổng phía bắc',
  occurredAt: '2026-12-01T09:00:00.000Z', publishedAt: '2026-12-02T09:00:00.000Z',
  status: 'open', visibility: 'visible', author: { displayName: 'Người nhặt' }, shareUrl: `${origin}/share/posts/found-wallet`,
};
const { shareUrl: _shareUrl, ...storedFields } = publicFields;
const detailRow = { ...storedFields, custody: null, avatarPublicId: null };

function setup(t, query, storage) {
  const app = Fastify();
  t.after(() => app.close());
  const db = { query: t.mock.fn(query) };
  app.register(scope => registerPosts(scope, db, 'test-cursor-secret', origin));
  app.register(scope => registerPublicPostPhotos(scope, db, storage));
  const request = (url, token) => app.inject({ method: 'GET', url, headers: authorization(token) });
  return { app, db, request };
}

test('UC-13 Core returns the same uncached public detail to guest, member and author', async t => {
  const { request, db } = setup(t, async (sql, params) => {
    if (sql.includes('FROM public.posts')) {
      assert.match(sql, /WHERE type = 'found' AND status = 'open' AND visibility = 'visible' AND post_id = \$1/);
      assert.doesNotMatch(sql, /SELECT\s+\*|private_note|original_text|verification_questions|author_account_id\s+AS/i);
      assert.deepEqual(params, ['found-wallet']);
      return { rows: [detailRow] };
    }
    assert.match(sql, /SELECT post_id, image_id FROM public\.public_post_renditions\s+WHERE post_id = ANY\(\$1::text\[\]\) ORDER BY post_id, position/);
    assert.deepEqual(params, [['found-wallet']]);
    return { rows: ['photo-first', 'photo-next'].map(image_id => ({ post_id: 'found-wallet', image_id })) };
  });

  for (const token of [undefined, memberToken, ownerToken]) {
    const response = await request(detailPath, token);
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(response.json(), {
      ...publicFields,
      photos: [
        { imageId: 'photo-first', url: `${origin}${detailPath}/photos/photo-first` },
        { imageId: 'photo-next', url: `${origin}${detailPath}/photos/photo-next` },
      ],
    });
  }
  assert.equal(db.query.mock.callCount(), 6);
});

test('UC-13 Core checks visibility again on each read and uses a common 404', async t => {
  let visible = true;
  const { request, db } = setup(t, async (sql, [id]) => {
    if (sql.includes('FROM public.public_post_renditions')) return { rows: [] };
    assert.match(sql, /WHERE type = 'found' AND status = 'open' AND visibility = 'visible' AND post_id = \$1/);
    return { rows: visible && id === detailRow.postId ? [detailRow] : [] };
  });
  const initial = await request(detailPath);
  assert.equal(initial.statusCode, 200, initial.body);
  assert.deepEqual(initial.json().photos, []);

  visible = false;
  const missing = await request('/api/v1/posts/missing');
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().code, 'RESOURCE_NOT_FOUND');
  for (const url of [detailPath, '/api/v1/posts/lost-wallet']) {
    const response = await request(url, ownerToken);
    assert.equal(response.statusCode, 404);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(response.json(), missing.json());
  }
  assert.equal(db.query.mock.callCount(), 5, 'missing detail skips photo lookup');
});

test('UC-13 Core returns 503 when rendition lookup fails after reading the post', async t => {
  const { request } = setup(t, async sql => {
    if (sql.includes('FROM public.posts')) return { rows: [detailRow] };
    throw new Error('rendition database unavailable');
  });
  const response = await request(detailPath);
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.json().code, 'SERVICE_UNAVAILABLE');
  assert.equal(response.json().postId, undefined);
});

test('UC-13 Core photo reads use the current public rendition and the post/photo pair', async t => {
  const bytes = Buffer.from('synthetic processed photo');
  const readAvatar = t.mock.fn(async key => {
    assert.equal(key, 'processed/current.webp');
    return bytes;
  });
  let currentPhoto = 'photo-first';
  const { request } = setup(t, async (sql, [postId, imageId]) => {
    assert.match(sql, /FROM public\.public_post_renditions\s+WHERE post_id = \$1 AND image_id = \$2/);
    return { rows: postId === detailRow.postId && imageId === currentPhoto
      ? [{ rendition_key: 'processed/current.webp' }] : [] };
  }, { readAvatar });
  const url = `${detailPath}/photos/photo-first`;
  const success = await request(url);
  assert.equal(success.statusCode, 200, success.body);
  assert.equal(success.headers['content-type'], 'image/webp');
  assert.equal(success.headers['cache-control'], 'no-store');
  assert.equal(success.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(success.rawPayload, bytes);

  currentPhoto = 'photo-replacement';
  const wrongPost = await request('/api/v1/posts/another-post/photos/photo-replacement');
  const replaced = await request(url);
  currentPhoto = undefined;
  const hidden = await request(`${detailPath}/photos/photo-replacement`, ownerToken);
  assert.equal(wrongPost.json().code, 'RESOURCE_NOT_FOUND');
  for (const response of [wrongPost, replaced, hidden]) {
    assert.equal(response.statusCode, 404);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(response.json(), wrongPost.json());
  }
  assert.equal(readAvatar.mock.callCount(), 1);
});

test('UC-13 Core authorizes claim questions by session and resource using a read-only operation', async t => {
  const { app, request } = setup(t, async () => assert.fail('Unexpected public database query'));
  const questions = [{ questionId: 'question-1', text: 'Bên trong ví có dấu hiệu gì?' }];
  const query = t.mock.fn(async (sql, params) => {
    assert.match(sql.trim(), /^SELECT/);
    if (sql.includes('FROM public.posts')) {
      assert.match(sql, /author_account_id <> \$2 AND visibility = 'visible'/);
      assert.equal(params[0], detailRow.postId);
      return { rows: params[1] === 'member' ? [{ status: 'open' }] : [] };
    }
    if (sql.includes('FROM public.post_interactions') || sql.includes('FROM public.post_interaction_events')) {
      return { rows: [] };
    }
    assert.match(sql, /FROM public\.published_verification_questions/);
    assert.deepEqual(params, [detailRow.postId]);
    return { rows: questions };
  });
  const identity = { async withSession(token, write, action) {
    assert.equal(write, false);
    const accountId = token === memberToken ? 'member' : token === ownerToken ? 'owner' : undefined;
    if (!accountId) return { status: 'invalidSession' };
    const at = new Date('2026-12-03T00:00:00Z');
    return { status: 'allowed', value: await action({ query }, { account_id: accountId }, { expires_at: at }, at) };
  } };
  app.register(scope => registerVerificationRoutes(scope, identity));

  const url = `${detailPath}/claim-questions`;
  const guest = await request(url);
  const expired = await request(url, 'e'.repeat(43));
  for (const response of [guest, expired]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.json().questions, undefined);
  }
  assert.equal(query.mock.callCount(), 0);
  const owner = await request(url, ownerToken);
  assert.equal(owner.statusCode, 404);
  assert.equal(owner.json().questions, undefined);
  assert.equal(query.mock.callCount(), 1, 'owner lookup stops before reading questions');
  const member = await request(url, memberToken);
  assert.equal(member.statusCode, 200, member.body);
  assert.equal(member.headers['cache-control'], 'no-store');
  assert.deepEqual(member.json(), { questions });
});
