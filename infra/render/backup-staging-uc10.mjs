// Read-only before-image for the narrowly scoped UC10 staging reconciliation.
// Use an existing core_identity login, verified TLS and a new private output file.
import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const root = new URL('../../', import.meta.url);
const { Client } = createRequire(new URL('apps/core/package.json', root))('pg');
const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD, PGSSLROOTCERT, LF_UC10_BACKUP_PATH } = process.env;
if (!PGHOST || !PGUSER || !PGPASSWORD || !PGSSLROOTCERT || !LF_UC10_BACKUP_PATH) {
  throw new Error('Set PGHOST, PGUSER, PGPASSWORD, PGSSLROOTCERT and LF_UC10_BACKUP_PATH');
}
const migration = await readFile(new URL('infra/render/reconcile-staging-uc10.sql', root), 'utf8');
const match = migration.match(/SELECT md5\(coalesce\(jsonb_agg\(jsonb_build_array\([\s\S]*?WHERE r.status = 'pending';/);
if (!match) throw new Error('Could not read the reconciliation fingerprint query');
const fingerprintQuery = match[0].replace(' INTO actual\n', ' AS actual\n');
const client = new Client({ host: PGHOST, port: Number(PGPORT || 5432), database: PGDATABASE || 'postgres',
  user: PGUSER, password: PGPASSWORD, ssl: { ca: await readFile(PGSSLROOTCERT, 'utf8'), rejectUnauthorized: true },
  connectionTimeoutMillis: 10000, query_timeout: 15000 });
await client.connect();
let snapshot;
try {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const identity = (await client.query('SELECT current_user AS role, current_database() AS database')).rows[0];
  if (identity.role !== 'core_identity' || identity.database !== 'postgres') throw new Error('Unexpected database role or database');
  const returns = (await client.query(`SELECT r.* FROM public.post_returns r
    WHERE r.status = 'pending' ORDER BY r.request_id`)).rows;
  const posts = (await client.query(`SELECT p.post_id, p.status, p.lifecycle_changed_at FROM public.posts p
    JOIN public.post_returns r USING (post_id) WHERE r.status = 'pending' ORDER BY p.post_id`)).rows;
  if (returns.length !== 2 || posts.length !== 2) throw new Error('Pending records differ from the approved scope');
  const fn = (await client.query("SELECT pg_get_functiondef('public.deliver_return_reminders()'::regprocedure) AS definition, md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS fingerprint")).rows[0];
  const data = (await client.query(fingerprintQuery)).rows[0];
  snapshot = { version: 'uc10_staging_reconcile_0_3', recordedAt: new Date().toISOString(),
    host: PGHOST, database: identity.database, dataFingerprint: data.actual,
    functionFingerprint: fn.fingerprint, posts, returns, reminderFunction: fn.definition };
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}
const text = JSON.stringify(snapshot, null, 2) + '\n';
const file = await open(LF_UC10_BACKUP_PATH, 'wx', 0o600);
try { await file.writeFile(text, 'utf8'); await file.sync(); } finally { await file.close(); }
const verified = await readFile(LF_UC10_BACKUP_PATH, 'utf8');
if (verified !== text) throw new Error('Backup verification failed');
console.log(JSON.stringify({ backupSha256: createHash('sha256').update(verified).digest('hex'),
  dataFingerprint: snapshot.dataFingerprint, functionFingerprint: snapshot.functionFingerprint,
  posts: snapshot.posts.length, returns: snapshot.returns.length }));
