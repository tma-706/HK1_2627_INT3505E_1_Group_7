// Restore ONLY the UC10 reconciliation before-image, never a full database backup.
// Call the CLI only after review, with a verified external file and owner credentials.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);
const { Client } = createRequire(new URL('apps/core/package.json', root))('pg');

export async function restoreUc10(client, snapshot, installedFunctionFingerprint) {
  if (snapshot.version !== 'uc10_staging_reconcile_0_3' || snapshot.posts?.length !== 2 ||
      snapshot.returns?.length !== 2 || !/^[0-9a-f]{32}$/.test(snapshot.dataFingerprint) ||
      !/^[0-9a-f]{32}$/.test(snapshot.functionFingerprint) || !/^[0-9a-f]{32}$/.test(installedFunctionFingerprint)) {
    throw new Error('Invalid recovery snapshot or installed function fingerprint');
  }
  const migration = await readFile(new URL('infra/render/reconcile-staging-uc10.sql', root), 'utf8');
  const match = migration.match(/SELECT md5\(coalesce\(jsonb_agg\(jsonb_build_array\([\s\S]*?WHERE r.status = 'pending';/);
  if (!match) throw new Error('Could not read the reconciliation fingerprint query');
  const fingerprintQuery = match[0].replace(' INTO actual\n', ' AS actual\n');
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(141501)');
    await client.query(`LOCK TABLE public.posts, public.post_returns, public.post_interactions,
      public.return_reminders, public.return_activity, public.return_dispute_reports,
      public.post_interaction_events IN SHARE ROW EXCLUSIVE MODE`);
    const marker = (await client.query(`SELECT count(*)::int AS n FROM public.schema_migrations
      WHERE version='uc10_staging_reconcile_0_3'`)).rows[0].n;
    const reverted = (await client.query(`SELECT count(*)::int AS n FROM public.schema_migrations
      WHERE version='uc10_staging_reconcile_0_3_reverted'`)).rows[0].n;
    const currentFunction = (await client.query("SELECT md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS hash")).rows[0].hash;
    if (marker !== 1 || reverted !== 0 || typeof snapshot.reminderFunction !== 'string' ||
        createHash('md5').update(snapshot.reminderFunction).digest('hex') !== snapshot.functionFingerprint ||
        currentFunction !== installedFunctionFingerprint) throw new Error('Recovery marker or function has changed');
    const current = (await client.query("SELECT r.* FROM public.post_returns r WHERE r.status='pending' ORDER BY r.request_id")).rows;
    if (JSON.stringify(current) !== JSON.stringify(snapshot.returns)) throw new Error('Pending return records have changed');
    const reminders = (await client.query(`SELECT count(*)::int AS n FROM public.return_reminders m
      JOIN public.post_returns r USING (request_id) WHERE r.status='pending'`)).rows[0].n;
    if (reminders !== 0) throw new Error('New reminders exist; recovery requires individual review');
    for (const post of snapshot.posts) {
      const originalReturn = snapshot.returns.find(row => row.post_id === post.post_id);
      if (!originalReturn) throw new Error('Backup post has no matching return');
      const updated = await client.query(`UPDATE public.posts SET status=$2, lifecycle_changed_at=$3
        WHERE post_id=$1 AND status='pendingReturnConfirmation' AND lifecycle_changed_at=$4`,
      [post.post_id, post.status, post.lifecycle_changed_at, originalReturn.started_at]);
      if (updated.rowCount !== 1) throw new Error('Post has changed since reconciliation');
    }
    const restoredFingerprint = (await client.query(fingerprintQuery)).rows[0].actual;
    if (restoredFingerprint !== snapshot.dataFingerprint) throw new Error('Recovered data does not match the external backup');
    await client.query(snapshot.reminderFunction);
    if ((await client.query("SELECT md5(pg_get_functiondef('public.deliver_return_reminders()'::regprocedure)) AS hash")).rows[0].hash !== snapshot.functionFingerprint) {
      throw new Error('Recovered reminder function does not match the external backup');
    }
    await client.query("INSERT INTO public.schema_migrations VALUES ('uc10_staging_reconcile_0_3_reverted')");
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD, PGSSLROOTCERT,
    LF_UC10_BACKUP_PATH, LF_UC10_BACKUP_SHA256, LF_UC10_INSTALLED_FUNCTION_MD5, LF_UC10_RECOVERY_ACK } = process.env;
  if (!PGHOST || !PGUSER || !PGPASSWORD || !PGSSLROOTCERT || !LF_UC10_BACKUP_PATH ||
      !/^[0-9a-f]{64}$/.test(LF_UC10_BACKUP_SHA256 || '') || LF_UC10_RECOVERY_ACK !== 'RESTORE') {
    throw new Error('Recovery requires owner credentials, CA, backup path/checksum and explicit RESTORE acknowledgement');
  }
  const raw = await readFile(LF_UC10_BACKUP_PATH, 'utf8');
  if (createHash('sha256').update(raw).digest('hex') !== LF_UC10_BACKUP_SHA256) throw new Error('Backup checksum mismatch');
  const snapshot = JSON.parse(raw);
  if (snapshot.host !== PGHOST || snapshot.database !== (PGDATABASE || 'postgres')) throw new Error('Backup target does not match the configured database');
  const client = new Client({ host: PGHOST, port: Number(PGPORT || 5432), database: PGDATABASE || 'postgres',
    user: PGUSER, password: PGPASSWORD, ssl: { ca: await readFile(PGSSLROOTCERT, 'utf8'), rejectUnauthorized: true },
    connectionTimeoutMillis: 10000, query_timeout: 15000 });
  await client.connect();
  try {
    const identity = (await client.query('SELECT current_user AS role, current_database() AS database')).rows[0];
    if (identity.role !== 'postgres' || identity.database !== 'postgres') throw new Error('Unexpected recovery role or database');
    await restoreUc10(client, snapshot, LF_UC10_INSTALLED_FUNCTION_MD5);
    console.log('UC10 before-image restored; original and recovery markers retained for manual review.');
  } finally { await client.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
