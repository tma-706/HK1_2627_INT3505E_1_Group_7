import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { registerPosts } from '../../../apps/core/dist/modules/posts/feed.js';
import { registerPublicShare } from '../../../apps/core/dist/modules/posts/public-share.js';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const Fastify = requireCore('fastify');
const origin = 'https://gateway.example.test';
const detailPath = '/api/v1/posts/found%20v%C3%AD%20%231';
const sharePath = '/share/posts/found%20v%C3%AD%20%231';

test('UC-14 Core issues the same canonical share URL for guest, member and author', async t => {
  const app = Fastify();
  t.after(() => app.close());
  const row = {
    postId: 'found ví #1', type: 'found', status: 'open', visibility: 'visible',
    title: 'Ví xanh', author: { displayName: 'Người nhặt' },
  };
  const query = t.mock.fn(async (sql, params) => {
    if (sql.includes('public.public_post_renditions')) {
      assert.deepEqual(params, [[row.postId]]);
      return { rows: [] };
    }
    assert.match(sql, /WHERE type = 'found' AND status = 'open' AND visibility = 'visible' AND post_id = \$1/);
    assert.deepEqual(params, [row.postId]);
    return { rows: [row] };
  });
  registerPosts(app, { query }, 'test-cursor-secret', origin);
  registerPublicShare(app);

  for (const authorization of [undefined, 'Bearer ' + 'm'.repeat(43), 'Bearer ' + 'o'.repeat(43)]) {
    const headers = authorization ? { authorization } : {};
    const detail = await app.inject({ url: detailPath, headers });
    assert.equal(detail.statusCode, 200, detail.body);
    assert.equal(detail.headers['cache-control'], 'no-store');
    assert.equal(detail.json().shareUrl, origin + sharePath);

    const destination = await app.inject({ url: new URL(detail.json().shareUrl).pathname, headers });
    assert.equal(destination.statusCode, 200);
    assert.match(destination.headers['content-type'], /^text\/html\b/);
    assert.ok(!destination.body.includes(row.title), 'the shell does not embed post data');
  }
  assert.equal(query.mock.callCount(), 6, 'only the API detail reads from storage');
});

test('UC-14 Core serves an uncached HTML shell and a same-origin browser script', async t => {
  const app = Fastify();
  t.after(() => app.close());
  registerPublicShare(app);

  const valid = await app.inject(sharePath);
  for (const path of [sharePath, '/share/posts', '/share/posts/one/extra']) {
    const response = await app.inject(path);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body, valid.body, 'the browser handles link validity');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
  }
  const [, style] = valid.body.match(/<style>([\s\S]+?)<\/style>/);
  const styleHash = createHash('sha256').update(style).digest('base64');
  const csp = valid.headers['content-security-policy'].split('; ');
  for (const directive of [
    "default-src 'none'", "script-src 'self'", "connect-src 'self'", 'img-src blob:',
    "frame-ancestors 'none'", `style-src 'sha256-${styleHash}'`,
  ]) {
    assert.ok(csp.includes(directive), directive);
  }

  const [, scriptPath] = valid.body.match(/<script type="module" src="([^"]+)"/);
  assert.equal(scriptPath, '/share/assets/post.js');
  const script = await app.inject(scriptPath);
  assert.equal(script.statusCode, 200);
  assert.match(script.headers['content-type'], /^text\/javascript\b/);
  assert.equal(script.headers['cache-control'], 'no-store');
  assert.equal(script.headers['x-content-type-options'], 'nosniff');
  assert.ok(script.body.length > 0);
});
