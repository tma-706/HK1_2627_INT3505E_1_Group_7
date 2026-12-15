import { capture } from '../zap/capture.mjs';
import assert from 'node:assert/strict';
import { subscribe } from 'node:diagnostics_channel';
import { randomBytes } from 'node:crypto';
import { yaml } from '../contract.mjs';
import { record, verify } from '../results.mjs';

const secret = () => randomBytes(32).toString('hex');
const surfaces = yaml('surfaces');
const actual = new Set();
let app;
// Observe the production registration graph without binding a port or using deployment credentials.
subscribe('fastify.initialization', ({fastify}) => {
  app = fastify;
  capture(app,'routes');
  app.log.level = 'silent';
  app.addHook('onRoute', ({method,url}) => {
    if (method !== 'HEAD') actual.add(method + ' ' + url.replace(/:(\w+)/g, '{}'));
  });
  app.listen = () => app.ready();
});
// Enable only document matching so the two catalog strategies must differ.
delete process.env.LF_MATCHING_ORIGIN;
delete process.env.LF_MATCHING_TOKEN;
Object.assign(process.env, {
  LF_MATCHING_SERVICE_URL:'https://matching.test',
  LF_ANDROID_APP_LINK_CERT_SHA256:'', PGHOST:'127.0.0.1', PGPORT:'1', LF_IDENTITY_DB_PASSWORD:secret(), LF_CURSOR_SECRET:secret(),
  LF_IDENTITY_OUTBOX_KEY:secret(), LF_MEDIA_PROVIDER:'supabase', LF_SUPABASE_URL:'https://storage.test',
  LF_SUPABASE_STORAGE_BUCKET:'private', LF_SUPABASE_STORAGE_KEY:secret(), LF_MEDIA_GRANT_SECRET:secret(),
  LF_PUBLIC_GATEWAY_ORIGIN:'https://core.test', LF_IMAGE_WORKER_ENABLED:'0',
});
try {
  await import('../../../apps/core/dist/api.js');
  const core = Object.entries(surfaces).filter(([id,s]) => s.route || id.startsWith('core '));
  assert.deepEqual(actual, new Set(core.map(([id,s]) => (s.route ?? id.slice(5)).replace(/\{\w+\}/g, '{}'))));
  for (const [id] of core) record('inventory/' + id);
  for (const [id,s] of core) {
    if (s.auth !== 'session') continue;
    const [method, path] = s.route.split(' ');
    const url = path.replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000001');
    const payload = id === 'changeMyPassword' ? {currentPassword:secret(),newPassword:secret()} : undefined;
    await verify('anonymous/' + id, async () => {
      const response = await app.inject({method,url,payload});
      assert.equal(response.statusCode,401,id);
    });
  }
  await verify('core-security-headers',async ()=>{
    for (const [url,status] of [['/api/v1/item-categories',200],['/api/v1/auth/sessions/current',401],
      ['/missing-fixture',404],['/ready',503]]) {
      const res=await app.inject(url);
      assert.equal(res.statusCode,status,url);
      assert.equal(res.headers['strict-transport-security'],'max-age=31536000',url);
      assert.equal(res.headers['x-content-type-options'],'nosniff',url);
    }
  });
  for (const [id, path] of [['share-root','/share/posts'],['share-item','/share/posts/sample']]) {
    await verify(id, async () => {
      const page = await app.inject(path);
      assert.equal(page.statusCode,200);
      assert.equal(page.headers['cache-control'],'no-store');
      assert.equal(page.headers['referrer-policy'],'no-referrer');
      assert.equal(page.headers['x-content-type-options'],'nosniff');
      assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
      assert.match(page.headers['content-security-policy'],/default-src 'none'/);
      assert.ok(page.headers['content-security-policy'].split(';').map(s=>s.trim()).includes("form-action 'none'"));
    });
  }
  await verify('share-script',async () => {
    const js = await app.inject('/share/assets/post.js');
    assert.equal(js.statusCode,200);
    assert.match(js.headers['content-type'],/^text\/javascript/);
    assert.equal(js.headers['x-content-type-options'],'nosniff');
    assert.equal(js.headers['cache-control'],'no-store');
  });
  await verify('android-links',async () => {
    const links = await app.inject('/.well-known/assetlinks.json');
    assert.equal(links.statusCode,200);
    assert.deepEqual(links.json(),[]);
  });
  const categories=await app.inject({url:'/api/v1/item-categories',headers:{origin:'https://client.test'}});
  await app.inject('/account/reset-password');
  await verify('catalog-fields',()=>{
    assert.equal(categories.statusCode,200);
    assert.deepEqual(Object.keys(categories.json()),['items']);
    for (const item of categories.json().items) {
      assert.deepEqual(Object.keys(item).sort(),['id','label','matchingEnabled','strategy']);
      assert.ok(item.label.trim().length > 0);
      const document = item.id === 'document_other';
      assert.equal(item.strategy, document ? 'document_fuzzy' : 'semantic');
      assert.equal(item.matchingEnabled,document);
    }
  });
  await verify('catalog-size',()=>{
    const expected=['document_other','backpack','wallet','phone','keys','other'];
    assert.deepEqual(categories.json().items.map(item=>item.id),expected);
  });
  const preview = await app.inject('/_media/preview');
  assert.equal(preview.statusCode,404);
  assert.equal(preview.headers['cache-control'],'private, no-store');
  assert.equal(preview.headers['x-content-type-options'],'nosniff');
  record('preview-cache');
} finally {
  await app?.close();
}
