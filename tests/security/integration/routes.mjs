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
  app.log.level = 'silent';
  app.addHook('onRoute', ({method,url}) => {
    if (method !== 'HEAD') actual.add(method + ' ' + url.replace(/:(\w+)/g, '{}'));
  });
  app.listen = () => app.ready();
});
Object.assign(process.env, {
  PGHOST:'127.0.0.1', PGPORT:'1', LF_IDENTITY_DB_PASSWORD:secret(), LF_CURSOR_SECRET:secret(),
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
  const preview = await app.inject('/_media/preview');
  assert.equal(preview.statusCode,404);
  assert.equal(preview.headers['cache-control'],'private, no-store');
  assert.equal(preview.headers['x-content-type-options'],'nosniff');
  record('preview-cache');
} finally {
  await app?.close();
}
