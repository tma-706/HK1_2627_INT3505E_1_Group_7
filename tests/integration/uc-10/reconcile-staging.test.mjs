// Run only against an explicitly provided disposable local PostgreSQL instance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../../', import.meta.url);
const require = createRequire(new URL('apps/core/package.json', root));
const { Client, Pool } = require('pg');
const fastify = require('fastify');
const port = Number(process.env.LF_UC10_TEST_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || process.env.LF_UC10_TEST_ACK !== 'DISPOSABLE') {
  throw new Error('Set LF_UC10_TEST_PORT and LF_UC10_TEST_ACK=DISPOSABLE for an empty disposable loopback PostgreSQL cluster');
}
const legacy = 'aa8f8af97a809df6c1463d1dcb4e574cc467e116';
const show = path => execFileSync('git', ['show', `${legacy}:${path}`], { cwd: root, encoding: 'utf8' });
const sql = readFileSync(new URL('infra/render/reconcile-staging-uc10.sql', root), 'utf8');
const bridge = readFileSync(new URL('infra/render/reconcile-staging-claim-notifications.sql', root), 'utf8');
const fingerprint = sql.match(/SELECT md5\(coalesce\(jsonb_agg\(jsonb_build_array\([\s\S]*?WHERE r.status = 'pending';/)[0]
  .replace(' INTO actual\n', ' AS actual\n');
const tlsCA = process.env.LF_UC10_TEST_CA;
const config = {
  host: '127.0.0.1', port, user: 'postgres', database: 'postgres',
  ssl: tlsCA ? { ca: readFileSync(tlsCA, 'utf8') } : false,
};

function legacyInit() {
  return show('db/init-local.sql').replace(/^SELECT 'CREATE ROLE[\s\S]*?\\gexec\r?\n/gm, '')
    .split(/\r?\n/).flatMap(line => {
      const value = line.trim();
      if (value.startsWith('\\ir migrations/')) return show('db/' + value.slice(4));
      if (value.startsWith('\\') || value.endsWith('\\gset') ||
          /^(BEGIN;|COMMIT;|ALTER ROLE.*PASSWORD|GRANT CONNECT ON DATABASE)/.test(value)) return [];
      return line;
    }).join('\n');
}

test('legacy UC10 staging reconciliation preserves records and applies Core and Worker behavior', async t => {
  const db = new Client(config);
  const dir = mkdtempSync(join(tmpdir(), 'lf-uc10-recovery-'));
  await db.connect();
  try {
    const guard = (await db.query(`SELECT
      EXISTS (SELECT FROM pg_database WHERE datallowconn AND NOT datistemplate AND datname <> 'postgres') AS other_databases,
      EXISTS (SELECT FROM pg_roles WHERE rolname IN ('core_reader','core_media','core_identity','identity_worker','profile_audit_reader','anon','authenticated','service_role')) AS app_roles,
      EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')) AS public_objects`)).rows[0];
    if (guard.other_databases || guard.app_roles || guard.public_objects) throw new Error('Refusing to initialize a nonempty PostgreSQL cluster');
    await db.query(`CREATE ROLE core_reader; CREATE ROLE core_media; CREATE ROLE core_identity LOGIN;
      CREATE ROLE identity_worker; CREATE ROLE profile_audit_reader;
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;`);
    await db.query(legacyInit());
    await db.query(bridge);
    const author = randomUUID(), partner = randomUUID(), outsider = randomUUID();
    await db.query(`INSERT INTO public.identity_accounts (account_id,email_normalized,password_hash,verified_at)
      VALUES ($1,'uc10-a@example.test','fixture',now()), ($2,'uc10-b@example.test','fixture',now()),
        ($3,'uc10-c@example.test','fixture',now())`, [author, partner, outsider]);
    for (const [id, hours] of [['old', 73], ['recent', 12]]) {
      await db.query(`INSERT INTO public.posts
        (post_id,type,title,description,category_id,area_id,occurred_at,published_at,status,visibility,
         custody,author_display_name,author_account_id,share_url)
        VALUES ($1,'found','Fixture post','Fixture description for UC10.','uncategorized','library',
          now(),now(),'open','visible','heldByFinder','Fixture',$2,'https://localhost')`, [id, author]);
      await db.query(`INSERT INTO public.post_interactions
        (interaction_kind,interaction_id,post_id,post_type,sender_account_id,status,author_readable)
        VALUES ('claim',$1,$2,'found',$3,'approved',true)`, [`${id}-interaction`, id, partner]);
      await db.query(`INSERT INTO public.post_returns
        (request_id,post_id,interaction_kind,interaction_id,initiator_id,counterpart_id,started_at,status)
        VALUES ($1,$2,'claim',$3,$4,$5,now() - ($6 * interval '1 hour'),'pending')`,
      [`${id}-return`, id, `${id}-interaction`, author, partner, hours]);
    }
    const before = (await db.query('SELECT request_id,started_at,status FROM public.post_returns ORDER BY request_id')).rows;
    const fnHash = (await db.query("SELECT md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS hash")).rows[0].hash;
    await db.query("UPDATE public.post_returns SET counterpart_id=$1 WHERE request_id='old-return'", [outsider]);
    const wrongActorHash = (await db.query(fingerprint)).rows[0].actual;
    await db.query("SELECT set_config('lost_found.uc10_snapshot_md5',$1,false), set_config('lost_found.uc10_reminder_md5',$2,false)", [wrongActorHash, fnHash]);
    await assert.rejects(db.query(sql), /Pending returns differ from the approved staging preflight/);
    await db.query('ROLLBACK');
    await db.query("UPDATE public.post_returns SET counterpart_id=$1 WHERE request_id='old-return'", [partner]);
    const dataHash = (await db.query(fingerprint)).rows[0].actual;
    const backup = { version: 'uc10_staging_reconcile_0_3', dataFingerprint: dataHash, functionFingerprint: fnHash,
      posts: (await db.query(`SELECT p.post_id,p.status,p.lifecycle_changed_at FROM public.posts p
        JOIN public.post_returns r USING(post_id) WHERE r.status='pending' ORDER BY p.post_id`)).rows,
      returns: (await db.query("SELECT r.* FROM public.post_returns r WHERE r.status='pending' ORDER BY r.request_id")).rows,
      reminderFunction: (await db.query("SELECT pg_get_functiondef('public.deliver_return_reminders()'::regprocedure) AS definition")).rows[0].definition };
    const backupFile = join(dir, 'before.json');
    const cliEnv = { ...process.env, PGHOST: '127.0.0.1', PGPORT: String(port), PGDATABASE: 'postgres',
      PGPASSWORD: 'synthetic', PGSSLROOTCERT: tlsCA, LF_UC10_BACKUP_PATH: backupFile };
    if (tlsCA) {
      const result = JSON.parse(execFileSync('node', ['infra/render/backup-staging-uc10.mjs'],
        { cwd: root, env: { ...cliEnv, PGUSER: 'core_identity' }, encoding: 'utf8' }));
      assert.equal(result.dataFingerprint, dataHash);
      assert.equal(result.functionFingerprint, fnHash);
      assert.equal(result.backupSha256, createHash('sha256').update(readFileSync(backupFile)).digest('hex'));
    } else writeFileSync(backupFile, JSON.stringify(backup), { mode: 0o600 });
    await db.query("SELECT set_config('lost_found.uc10_snapshot_md5','',false), set_config('lost_found.uc10_reminder_md5','',false)");
    await assert.rejects(db.query(sql), /fingerprint is missing or has changed/);
    await db.query('ROLLBACK');
    await db.query("SELECT set_config('lost_found.uc10_snapshot_md5',$1,false), set_config('lost_found.uc10_reminder_md5',$2,false)", ['0'.repeat(32), fnHash]);
    await assert.rejects(db.query(sql), /snapshot is missing or has changed/);
    await db.query('ROLLBACK');
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.posts WHERE status='open'")).rows[0].n, 2);
    await db.query("SELECT set_config('lost_found.uc10_snapshot_md5',$1,false), set_config('lost_found.uc10_reminder_md5',$2,false)", [dataHash, fnHash]);
    await db.query(sql);
    assert.deepEqual((await db.query('SELECT request_id,started_at,status FROM public.post_returns ORDER BY request_id')).rows, before);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.posts WHERE status='pendingReturnConfirmation'")).rows[0].n, 2);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='uc10_staging_reconcile_0_3'")).rows[0].n, 1);
    const acl = await db.query(`SELECT has_table_privilege('anon','public.uc10_staging_reconcile_backup','SELECT') AS anon,
      has_table_privilege('core_identity','public.uc10_staging_reconcile_backup','SELECT') AS core,
      has_table_privilege('identity_worker','public.uc10_staging_reconcile_backup','SELECT') AS worker`);
    assert.deepEqual(acl.rows[0], { anon: false, core: false, worker: false });
    await assert.rejects(db.query(sql), /already recorded/);
    await db.query('ROLLBACK');
    // Exercise recovery from a separate file against the isolated database.
    {
      const fromFile = JSON.parse(readFileSync(backupFile, 'utf8'));
      const installed = (await db.query("SELECT md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS hash")).rows[0].hash;
      const { restoreUc10 } = await import(new URL('infra/render/restore-staging-uc10.mjs', root));
      await assert.rejects(restoreUc10(db, fromFile, '0'.repeat(32)), /marker or function has changed/);
      await db.query("INSERT INTO public.return_dispute_reports(report_id,request_id,reporter_id,created_at) VALUES ('new-report','old-return',$1,now())", [author]);
      await assert.rejects(restoreUc10(db, fromFile, installed), /Recovered data does not match/);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM public.posts WHERE status='pendingReturnConfirmation'")).rows[0].n, 2);
      await db.query("DELETE FROM public.return_dispute_reports WHERE report_id='new-report'");
      await db.query("UPDATE public.posts SET status='open' WHERE post_id='recent'");
      await assert.rejects(restoreUc10(db, fromFile, installed), /Post has changed/);
      assert.equal((await db.query("SELECT status FROM public.posts WHERE post_id='old'")).rows[0].status, 'pendingReturnConfirmation');
      await db.query("UPDATE public.posts SET status='pendingReturnConfirmation' WHERE post_id='recent'");
      await db.query('DROP TABLE public.uc10_staging_reconcile_backup');
      if (tlsCA) {
        const env = { ...cliEnv, PGUSER: 'postgres', LF_UC10_RECOVERY_ACK: 'RESTORE',
          LF_UC10_INSTALLED_FUNCTION_MD5: installed,
          LF_UC10_BACKUP_SHA256: createHash('sha256').update(readFileSync(backupFile)).digest('hex') };
        assert.throws(() => execFileSync('node', ['infra/render/restore-staging-uc10.mjs'],
          { cwd: root, env: { ...env, LF_UC10_BACKUP_SHA256: '0'.repeat(64) }, stdio: 'pipe' }));
        execFileSync('node', ['infra/render/restore-staging-uc10.mjs'], { cwd: root, env, stdio: 'pipe' });
        t.diagnostic('Verified TLS backup and restore CLI with synthetic core_identity/postgres roles; incorrect checksum rejected.');
      } else await restoreUc10(db, fromFile, installed);
    }
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.posts WHERE status='open'")).rows[0].n, 2);
    assert.equal((await db.query("SELECT md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS hash")).rows[0].hash, fnHash);
    // Reset only the disposable fixture, then repeat the candidate for behavioral checks.
    await db.query("DELETE FROM public.schema_migrations WHERE version IN ('uc10_staging_reconcile_0_3','uc10_staging_reconcile_0_3_reverted')");
    await db.query(sql);
    const { deliverReturnReminders } = await import(new URL('apps/core/dist/modules/conversations/message-notifications.js', root));
    await db.query('SET ROLE identity_worker');
    await deliverReturnReminders(db);
    await deliverReturnReminders(db);
    await db.query('RESET ROLE');
    const reminders = (await db.query('SELECT request_id,hours FROM public.return_reminders ORDER BY request_id,hours')).rows;
    assert.deepEqual(reminders, [{ request_id: 'old-return', hours: 24 }, { request_id: 'old-return', hours: 48 }]);
    const { changeReturn } = await import(new URL('apps/core/dist/modules/posts/post-returns.js', root));
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE core_identity');
    await assert.rejects(changeReturn({ client: db, accountId: partner }, 'old', 'old-return'), error => error.status === 409 || error.statusCode === 409);
    await db.query('ROLLBACK');
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE core_identity');
    const result = await changeReturn({ client: db, accountId: partner }, 'recent', 'recent-return');
    assert.equal(result.status, 'returned');
    await db.query('COMMIT');
    assert.equal((await db.query("SELECT status FROM public.post_returns WHERE request_id='recent-return'")).rows[0].status, 'confirmed');
    const reviewer = randomUUID();
    await db.query(`INSERT INTO public.identity_accounts(account_id,email_normalized,password_hash,verified_at,role)
      VALUES ($1,'uc10-admin@example.test','fixture',now(),'admin')`, [reviewer]);
    await db.query('INSERT INTO public.return_review_readers(account_id) VALUES ($1)', [reviewer]);
    await db.query("UPDATE public.post_returns SET started_at=clock_timestamp()-interval '169 hours' WHERE request_id='old-return'");
    await db.query('SET ROLE identity_worker');
    await deliverReturnReminders(db);
    await db.query('RESET ROLE');
    assert.equal((await db.query("SELECT status FROM public.post_returns WHERE request_id='old-return'")).rows[0].status, 'pending');
    const { listReturnReviews } = await import(new URL('apps/core/dist/modules/posts/post-returns.js', root));
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE core_identity');
    const queue = await listReturnReviews({ client: db, accountId: reviewer }, {}, 'test-secret');
    assert.ok(queue.items.some(item => item.requestId === 'old-return'));
    await assert.rejects(listReturnReviews({ client: db, accountId: partner }, {}, 'test-secret'), error => error.status === 403);
    await db.query('ROLLBACK');
    const { listMyNotifications } = await import(new URL('apps/core/dist/modules/conversations/message-notifications.js', root));
    const collisionId = randomUUID(), historicalId = randomUUID(), partnerActivityId = randomUUID();
    await db.query(`INSERT INTO public.return_activity(notification_id,event,post_id,resource_id,target,recipient_id,created_at,dedupe_key)
      VALUES ($3,'returnCompleted','old','conversation-old','conversation',$1,'2026-01-01','old-return'),
             ($4,'unknownPrivateEvent','old','conversation-other','conversation',$1,'2026-01-01','old-return'),
             ($5,'returnSelected','old','claim-old','claim',$2,'2026-01-01','old-return')`,
    [author, partner, collisionId, historicalId, partnerActivityId]);
    await db.query(`INSERT INTO public.message_notifications(notification_id,message_id,recipient_account_id,created_at)
      VALUES ($1,'fixture-message',$2,'2026-01-01'), ($3,'other-fixture-message',$2,'2026-02-01')`,
    [collisionId, author, partnerActivityId]);
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE core_identity');
    const firstPage = await listMyNotifications({ client: db, accountId: author }, { limit: '1' }, 'test-secret');
    const history = [...firstPage.items];
    let cursor = firstPage.nextCursor;
    while (cursor) { const page = await listMyNotifications({ client: db, accountId: author }, { limit: '1', cursor }, 'test-secret'); history.push(...page.items); cursor = page.nextCursor; }
    assert.equal(history.length, 4);
    assert.deepEqual(new Set(history.filter(item => item.legacyEvent).map(item => item.legacyEvent)), new Set(['returnCompleted', 'other']));
    assert.equal(new Set(history.map(item => item.notificationId)).size, history.length);
    assert.equal(history.find(item => item.notificationId === 'm:' + collisionId).previousNotificationId, null);
    assert.equal(history.find(item => item.notificationId === 'l:' + collisionId).previousNotificationId, null);
    assert.equal(history.find(item => item.notificationId === 'l:' + historicalId).previousNotificationId, historicalId);
    assert.equal(history.find(item => item.notificationId === 'm:' + partnerActivityId).previousNotificationId, partnerActivityId);
    const partnerInbox = await listMyNotifications({ client: db, accountId: partner }, {}, 'test-secret');
    assert.equal(partnerInbox.items.find(item => item.notificationId === 'l:' + partnerActivityId).previousNotificationId, partnerActivityId);
    assert.ok(!partnerInbox.items.some(item => history.some(other => item.notificationId === other.notificationId)));
    await assert.rejects(listMyNotifications({ client: db, accountId: partner }, { limit: '1', cursor: firstPage.nextCursor }, 'test-secret'), error => error.status === 400);
    await db.query('ROLLBACK');

    await t.test('notification HTTP route checks sessions, privacy headers and cross-recipient cursors', async () => {
      const { createIdentityService } = await import(new URL('apps/core/dist/modules/identity/service.js', root));
      const { tokenDigest } = await import(new URL('apps/core/dist/modules/identity/credentials.js', root));
      const { registerClaimConversationRoutes } = await import(new URL(
        'apps/core/dist/modules/claims/claim-conversation-routes.js', root));
      const token = () => randomBytes(32).toString('base64url');
      const authorToken = token(), partnerToken = token(), expiredToken = token(), revokedToken = token();
      await db.query(`INSERT INTO public.identity_sessions(token_digest,account_id,issued_at,expires_at,revoked_at)
        VALUES ($1,$5,now(),now()+interval '8 hours',NULL), ($2,$6,now(),now()+interval '8 hours',NULL),
          ($3,$5,now()-interval '9 hours',now()-interval '1 hour',NULL),
          ($4,$5,now(),now()+interval '8 hours',now())`,
      [authorToken, partnerToken, expiredToken, revokedToken].map(tokenDigest).concat(author, partner));
      const pool = new Pool({ ...config, user: 'core_identity' });
      const app = fastify();
      try {
        await app.register(instance => registerClaimConversationRoutes(
          instance, createIdentityService(pool, randomBytes(32)), 'test-secret'));
        const readInbox = (accessToken, cursor) => app.inject({
          method: 'GET', url: '/api/v1/me/notifications', query: { limit: '1', ...(cursor && { cursor }) },
          headers: accessToken && { authorization: 'Bearer ' + accessToken },
        });
        for (const invalid of [undefined, expiredToken, revokedToken]) {
          assert.equal((await readInbox(invalid)).statusCode, 401);
        }
        const response = await readInbox(authorToken);
        assert.equal(response.statusCode, 200);
        assert.equal(response.headers['cache-control'], 'no-store');
        assert.deepEqual(response.json().items, JSON.parse(JSON.stringify(history.slice(0, 1))));
        const cursor = response.json().nextCursor;
        assert.equal((await readInbox(partnerToken, cursor)).statusCode, 400);
        const second = await readInbox(authorToken, cursor);
        assert.deepEqual(second.json().items, JSON.parse(JSON.stringify(history.slice(1, 2))));
      } finally {
        await app.close();
        await pool.end();
      }
    });
  } finally {
    await db.end();
    rmSync(dir, { recursive: true, force: true });
  }
});
