#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
npm run build --prefix apps/core
node tests/integration/workflow/contract.mjs
export LF_MATCH_TEST_ADMIN_PASSWORD="$(openssl rand -hex 24)"
container=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_USER=campus_admin \
  -e POSTGRES_DB=matching_test -e POSTGRES_PASSWORD="$LF_MATCH_TEST_ADMIN_PASSWORD" \
  -v "$PWD/db:/review:ro" postgres:17-alpine)
trap 'docker stop -t 2 "$container" >/dev/null' EXIT
export LF_MATCH_TEST_PGPORT="$(docker port "$container" 5432 | cut -d: -f2)"
psql_test() {
  docker exec -i -e CORE_DB_PASSWORD=test-reader \
    -e IDENTITY_DB_PASSWORD=test-identity -e IDENTITY_WORKER_DB_PASSWORD=test-worker \
    -w /review "$container" psql -q -U campus_admin -d matching_test -v ON_ERROR_STOP=1 "$@"
}
attempt=0
until docker exec "$container" pg_isready -h 127.0.0.1 -U campus_admin -d matching_test >/dev/null; do
  attempt=$((attempt+1))
  [ "$attempt" -lt 60 ] || exit 1
  sleep 1
done
# Exercise both a populated upgrade and a second, no-op run.
{ sed "/version = '031_unified_returns'/,\$d" db/init-local.sql; echo 'COMMIT;'; } | psql_test
psql_test < tests/integration/workflow/legacy.sql
node tests/integration/workflow/ready.mjs 503
{ sed "/version = '033_compact_workflow'/,\$d" db/init-local.sql; echo 'COMMIT;'; } | psql_test
psql_test < tests/integration/workflow/before-033.sql
psql_test -c 'CREATE ROLE core_media NOLOGIN'
# A legacy orphan must abort the migration. The failed transaction is discarded on disconnect.
if result=$(psql_test 2>&1 <<'SQL'
BEGIN;
INSERT INTO claim_notifications(notification_id,claim_id,recipient_account_id,created_at)
SELECT 'synthetic-orphan','missing',account_id,now() FROM identity_accounts LIMIT 1;
\i migrations/033_compact_workflow.sql
ROLLBACK;
SQL
); then
  echo 'Expected migration to reject an orphan' >&2
  exit 1
fi
echo "$result" | grep -q '033: orphan claim notifications'
echo 'PASS orphan notification rejected'
# Rehearse rollback after the complete DDL, then check the original objects.
psql_test <<'SQL'
BEGIN;
\i migrations/033_compact_workflow.sql
ROLLBACK;
DO $$
BEGIN
  IF NOT EXISTS(SELECT FROM claim_submissions WHERE claim_id='legacy-pending')
     OR NOT EXISTS(SELECT FROM return_reminders WHERE notification_id='prior-reminder')
     OR to_regclass('public.notifications') IS NOT NULL
  THEN RAISE EXCEPTION 'Rollback failed'; END IF;
END;
$$;
SQL
{ sed "/version = '036_remove_legacy_schemas'/,\$d" db/init-local.sql; echo 'COMMIT;'; } | psql_test
psql_test < tests/integration/workflow/after-033.sql
psql_test < tests/integration/workflow/archive-035.sql
echo 'PASS 035 staging archive and rollback'
# Missing backup and changes since backup must both veto retirement.
fingerprint=$(psql_test -At -f archive-036.sql -c 'SELECT pg_temp.archive_036_sha256()')
for change in missing changed; do
  if [ "$change" = missing ]; then
    setup='SELECT 1;'
  else
    setup="SET LOCAL app.archive_036_sha256='$fingerprint'; DELETE FROM lf_archive.message_reports;"
  fi
  if result=$(printf 'BEGIN;\n%s\n\\i apply-036.sql\nROLLBACK;\n' "$setup" | psql_test 2>&1); then
    echo 'Missing or stale backup accepted' >&2
    exit 1
  fi
  echo "$result" | grep -q '036: missing or mismatched'
done
psql_test -v archive_036_sha256="$fingerprint" -f init-local.sql
psql_test -f init-local.sql
echo 'PASS 036 snapshot verification and idempotent upgrade'
node tests/integration/workflow/ready.mjs 200
if [ "${LF_SECURITY_SUITE:-}" = 1 ]; then
  psql_test -c 'CREATE DATABASE workers_test TEMPLATE matching_test'
  docker exec -i -e LF_IMAGE_WORKER_DB_PASSWORD=test-image "$container" psql -q -U campus_admin -d workers_test -v ON_ERROR_STOP=1 < infra/render/grant-image-worker.sql
  node tests/security/integration/workers.mjs
  psql_test -c 'CREATE DATABASE documents_test TEMPLATE matching_test'
  LF_DOCUMENT_TEST_DISPOSABLE=1 LF_DOCUMENT_TEST_DATABASE=documents_test \
    LF_DOCUMENT_TEST_PGPORT="$LF_MATCH_TEST_PGPORT" LF_DOCUMENT_TEST_ADMIN_PASSWORD="$LF_MATCH_TEST_ADMIN_PASSWORD" \
    node --import ./tests/security/integration/document-fixtures.mjs tests/integration/documents/run.mjs
fi
node tests/integration/workflow/run.mjs
node tests/integration/matching-suggestions/run.mjs
psql_test -f check-workflow.sql
psql_test -At < tests/integration/workflow/erd.sql | node tests/integration/workflow/erd.mjs
PGHOST=127.0.0.1 PGPORT="$LF_MATCH_TEST_PGPORT" PGUSER=core_identity PGPASSWORD=test-identity \
  LF_IDENTITY_OTP_TEST_DB=matching_test LF_IDENTITY_OTP_WORKER_USER=identity_worker \
  LF_IDENTITY_OTP_WORKER_PASSWORD=test-worker LF_IDENTITY_OUTBOX_KEY="$(openssl rand -hex 32)" \
  node --test tests/integration/cross-uc/identity-otp.test.mjs
LF_GOOGLE_TEST_DATABASE_URL="postgres://core_identity:test-identity@127.0.0.1:$LF_MATCH_TEST_PGPORT/matching_test" \
  node --test tests/integration/cross-uc/google-identity.test.mjs
