#!/usr/bin/env bash
set -euo pipefail

: "${COMPOSE_PROJECT_NAME:?Use the disposable staging Compose project}"
case "$COMPOSE_PROJECT_NAME" in
  lf-contract-* ) ;;
  * ) echo 'Expected an lf-contract-* staging project' >&2; exit 1 ;;
esac

database="uc10_upgrade_$(openssl rand -hex 6)"
admin=(docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U campus_admin -d campus)
"${admin[@]}" -c "CREATE DATABASE $database"
trap '"${admin[@]}" -c "DROP DATABASE $database"' EXIT

docker compose run --rm --no-deps -T -e "PGDATABASE=$database" --entrypoint sh migrate -es <<'SH'
cd /sql
psql() { command psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# Bootstrap the pre-upgrade schema using the same migration entry point as Core.
sed -n "/^SELECT NOT EXISTS .*version = '020'/q;p" init-local.sql > /tmp/uc10-before-020.sql
printf '\nCOMMIT;\n' >> /tmp/uc10-before-020.sql
psql -f - < /tmp/uc10-before-020.sql
test "$(psql -Atc 'SELECT max(version) FROM public.schema_migrations')" = 019

psql <<'SQL'
INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at,
  published_at, status, visibility, author_display_name, share_url)
VALUES ('uc10-upgrade-fixture', 'lost', 'Bài thử trước migration', 'Bài Lost có sẵn trước 020.',
  'accessories', 'vnu-xuan-thuy', now(), now(), 'closed', 'visible', 'Tác giả thử', '/posts/uc10-upgrade-fixture');
SQL

for pass in first second; do
  psql -v seed_public_posts=false -f init-local.sql
  test "$(psql -Atc "SELECT count(*) FROM public.schema_migrations WHERE version = '020'")" = 1
  test "$(psql -Atc "SELECT status FROM public.posts WHERE post_id = 'uc10-upgrade-fixture'")" = closed
  test "$(psql -Atc "SELECT has_table_privilege('core_identity', 'public.post_returns', 'SELECT')")" = t
  test "$(psql -Atc "SELECT has_function_privilege('identity_worker', 'public.deliver_return_reminders()', 'EXECUTE')")" = t
  echo "Migration 019 to 020: $pass application preserved the existing post and expected grants."
done
SH
