import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from '../apps/core/node_modules/fastify/fastify.js';
import { registerProfile } from '../apps/core/dist/modules/profile/routes.js';
import { scriptedDb } from './support/scripted-db.mjs';

test('directory lookup requires both administrator role and explicit permission', async t => {
  const at = new Date('2026-12-04T00:00:00Z');
  const lookupPermission = { sql: /FROM public.account_lookup_permissions/ };
  const permitted = [
    { ...lookupPermission, rows: [{}] },
    { sql: /FROM public.identity_accounts a LEFT JOIN/ },
    { sql: /INSERT INTO public.profile_audit.*admin_accounts_read/ },
  ];
  for (const [role, steps, expected] of [
    ['member', [], 403],
    ['admin', [lookupPermission], 403],
    ['admin', permitted, 200],
  ]) {
    const db = scriptedDb(...steps);
    const app = Fastify();
    t.after(() => app.close());
    const identity = {
      async withSession(_token, write, action) {
        assert.equal(write, false);
        return {
          status: 'allowed',
          value: await action(db, { account_id: 'directory-fixture', role }, {}, at),
        };
      },
    };
    await registerProfile(app, identity, 'https://localhost', 'fixture-cursor-key');
    const reply = await app.inject({ method: 'GET', url: '/api/v1/admin/accounts' });
    assert.equal(reply.statusCode, expected);
    if (expected === 200) assert.deepEqual(reply.json(), { items: [], nextCursor: null });
    db.assertDone();
  }
});
