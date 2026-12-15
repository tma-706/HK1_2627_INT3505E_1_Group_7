#!/usr/bin/env bash
set -euo pipefail
suite=tests/performance/locust
case "$COMPOSE_PROJECT_NAME" in lf-perf-*) ;; *) exit 2 ;; esac
export COMPOSE_PROJECT_NAME
{
  echo "Runner: $RUNNER_OS $RUNNER_ARCH $ImageOS"
  echo "vCPU: $(nproc)"
  grep MemTotal /proc/meminfo
  docker info --format 'Docker CPUs: {{.NCPU}} RAM (bytes): {{.MemTotal}}'
  docker compose version
  node -v
  python -V
  python -m pip freeze
} > evidence/environment.txt

cleanup() {
  if [[ -n "${monitor:-}" ]]; then
    kill "$monitor" 2>/dev/null || true
    wait "$monitor" 2>/dev/null || true
    monitor=""
  fi
  docker compose down --volumes --remove-orphans
}
trap cleanup EXIT
docker compose build core worker object-store-init object-store
status=0
measure() {
  local name=$1
  echo "Measuring $name"
  python "$suite/locustfile.py" "$name" "evidence/$name" || status=1
}
for name in "$PROFILE" "$CHECK"; do
  [[ -n "$name" ]] || continue
  docker compose up -d --no-build --wait --wait-timeout 360 nginx media-edge worker
  docker compose images --format json > "evidence/$name-images.json"
  if [[ "$name" == smoke ]]; then
    for flow in uc08 discovery publication document claim-return account google; do
      measure "smoke-$flow"
    done
  else
    ids=$(docker compose ps -q db core worker)
    (
      while sleep 15; do
        date -u +%FT%TZ
        docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' $ids || break
      done
    ) > "evidence/$name-resources.txt" &
    monitor=$!
    measure "$name"
    # Keep only counters. Raw logs can include SQL values and user data.
    docker compose logs --no-color db | awk '
      /canceling statement due to statement timeout/ {timeouts++}
      /deadlock detected/ {deadlocks++}
      END {printf "statement_timeouts=%d\ndeadlocks=%d\n",timeouts,deadlocks}
    ' > "evidence/$name-database.txt"
  fi
  cleanup
done
trap - EXIT
exit "$status"
