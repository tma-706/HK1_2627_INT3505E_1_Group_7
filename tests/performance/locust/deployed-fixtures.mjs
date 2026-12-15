// One disposable Supabase test database per workflow attempt.
import { execFileSync } from 'node:child_process';
import { prepare } from './fixtures.mjs';

const settings = JSON.parse(process.argv[2]);
const { LF_PERF_CORE: core, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt,
  PGHOST, PGUSER, PGPASSWORD, PGSSLROOTCERT } = process.env;
if (!/^https:\/\/[a-z0-9-]+-perf(?:ormance)?(?:-[a-z0-9]+)?\.onrender\.com$/.test(core)
    || settings.endpoints.gateway !== core || !/^\d+$/.test(run) || !/^\d+$/.test(attempt)
    || !/^[a-z0-9.-]+\.supabase\.(com|co)$/.test(PGHOST)
    || !/^perf_seed\.[a-z0-9]+$/.test(PGUSER) || !PGPASSWORD || !PGSSLROOTCERT) {
  console.error('Missing isolated Render/Supabase configuration');
  process.exit(1);
}

// A second workflow cannot reuse a database containing previous test data.
// The owner creates the marker on a fresh test project and binds it to Core.
const guard = `BEGIN;
SET LOCAL lock_timeout = '10s';
DO $guard$
DECLARE previous text;
BEGIN
  SELECT run_id INTO STRICT previous FROM public.perf_target
    WHERE origin = '${core}' FOR UPDATE;
  IF previous IS NULL THEN
    IF EXISTS (SELECT account_id FROM public.identity_accounts) OR EXISTS (SELECT post_id FROM public.posts)
    THEN RAISE EXCEPTION 'Test database must be empty'; END IF;
    UPDATE public.perf_target SET run_id = '${run}-${attempt}' WHERE origin = '${core}';
  ELSIF previous <> '${run}-${attempt}' THEN
    RAISE EXCEPTION 'Test database already used';
  END IF;
END $guard$;
`;

try {
  const result = prepare(settings, sql => {
    if (!sql.startsWith('BEGIN;')) throw new Error();
    execFileSync('psql', ['-Xq', '-v', 'ON_ERROR_STOP=1'], {
      env: { PATH: process.env.PATH, PGHOST, PGUSER, PGPASSWORD, PGSSLROOTCERT,
        PGPORT: '5432', PGDATABASE: 'postgres', PGSSLMODE: 'verify-full', PGCONNECT_TIMEOUT: '15' },
      input: guard + sql.slice('BEGIN;'.length), timeout: 390000, stdio: ['pipe', 'ignore', 'pipe'],
    });
  });
  console.log(JSON.stringify(result));
} catch {
  console.error('Fixture transaction failed. Check TLS, perf_seed grants, empty database and perf_target marker.');
  process.exitCode = 1;
}
