#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
: "${COMPOSE_PROJECT_NAME:?Set COMPOSE_PROJECT_NAME to the disposable test project}"
export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME-upgrade"
baseline=$(mktemp -d)
cleanup() {
  result=$?
  trap - EXIT
  if [ "$result" -ne 0 ]; then
    docker compose logs --no-color --tail 40 db >&2 || true
  fi
  docker compose down --volumes --remove-orphans
  rm -rf "$baseline"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Last product revision whose DB bootstrap ends at migration 009.
git archive 7cd5431d1a72ad00a714f88fbd791a8de36f94bb db | tar -x -C "$baseline"
docker compose up --wait --wait-timeout 60 db
docker compose run --rm --no-deps -v "$baseline/db:/baseline:ro" migrate psql -X -f /baseline/init-local.sql

sql() {
  docker compose exec -T db psql -XAtq -v ON_ERROR_STOP=1 -U campus_admin -d campus -c "$1"
}

verify() {
  expected=$1
  actual=$(sql "$2")
  if [ "$actual" != "$expected" ]; then
    printf 'Expected [%s] but got [%s] for %s\n' "$expected" "$actual" "$2" >&2
    return 1
  fi
}

versions="SELECT string_agg(version, ',' ORDER BY version) FROM public.schema_migrations"
verify 001,002,003,004,005,006,007,008,009 "$versions"
verify 1 "SET ROLE core_reader; SELECT count(*) FROM public.posts WHERE post_id = 'fixture-lost-wallet'"
sql "UPDATE public.posts SET title = 'Preserve modified legacy fixture' WHERE post_id = 'fixture-lost-wallet'"

expected_versions=$(for migration in db/migrations/*.sql; do
  name=${migration##*/}
  printf '%s\n' "${name%%_*}"
done | paste -sd ',' -)
for pass in upgrade reapply; do
  docker compose run --rm --no-deps migrate
  verify "$expected_versions" "$versions"
  verify 'Preserve modified legacy fixture' "SELECT title FROM public.posts WHERE post_id = 'fixture-lost-wallet'"
  verify 0 "SET ROLE core_reader; SELECT count(*) FROM public.posts WHERE post_id = 'fixture-lost-wallet'"
  verify 1 "SET ROLE core_reader; SELECT count(*) FROM public.posts WHERE post_id = 'fixture-found-keys'"
  printf 'Migration %s verified.\n' "$pass"
done
