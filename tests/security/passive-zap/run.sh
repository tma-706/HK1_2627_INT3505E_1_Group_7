#!/usr/bin/env bash
set -euo pipefail
umask 077

root=$(git rev-parse --show-toplevel)
out=$1
revision=$2
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 2
policy=$3
mkdir -p "$out"
out=$(cd "$out" && pwd)
phase=revision
checkout=
project=
finish() {
  local status=$?
  trap - EXIT
  if [[ -n "$project" ]] && ! stack 45s down --volumes --remove-orphans --timeout 5 >/dev/null 2>&1; then
    printf '{"revision":"%s","result":"infrastructure_failure","phase":"cleanup"}\n' "$revision" > "$out/cleanup.json"
    status=5
  fi
  if [[ ! -s "$out/verdict.json" ]]; then
    local result=infrastructure_failure
    [[ "$phase" != passive ]] || result=missing_evidence
    printf '{"revision":"%s","result":"%s","phase":"%s"}\n' "$revision" "$result" "$phase" > "$out/verdict.json"
    status=2
  fi
  [[ -z "$checkout" ]] || rm -rf -- "$checkout"
  cat "$out/verdict.json"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

test "$(git -C "$root" rev-parse HEAD)" = "$revision"
test "$revision" = "$(git -C "$root" rev-parse "$revision^{commit}")"

# Use only tracked inputs and disposable connection settings.
for variable in ${!LF_@}; do unset "$variable"; done
export LF_IDENTITY_OUTBOX_KEY ZAP_API_KEY
LF_IDENTITY_OUTBOX_KEY=$(openssl rand -hex 32)
ZAP_API_KEY=$(openssl rand -hex 24)

phase=prepare
checkout=$(mktemp -d)
git -C "$root" archive "$revision" | (umask 022; tar -xf - -C "$checkout")
suite="$checkout/tests/security/passive-zap"
sh "$checkout/infra/nginx/generate-local-tls.sh" >/dev/null 2>&1
chmod a+r "$checkout/.local/tls/gateway-ca.crt"

stack() {
  local limit=$1
  shift
  timeout --kill-after=10s "$limit" docker compose --env-file /dev/null --project-name "$project" \
    --project-directory "$checkout" -f "$checkout/compose.yaml" -f "$checkout/compose.core.yaml" \
    -f "$checkout/compose.test-mail.yaml" -f "$suite/compose.yaml" "$@"
}
project="lf-zap-$(openssl rand -hex 6)"
phase=build
stack 8m build core worker object-store object-store-init >/dev/null 2>&1
phase=startup
stack 4m up -d --no-build --wait --wait-timeout 150 nginx media-edge worker zap >/dev/null 2>&1
phase=versions
for service in nginx core worker db mailbox object-store zap; do
  container=$(stack 20s ps -q "$service")
  printf '%s ' "$service"
  docker inspect --format '{{.Config.Image}} {{.Image}}' "$container"
done > "$out/images.txt"
phase=passive
stack 3m exec -T zap python3 - "$revision" < "$suite/passive.py" > "$checkout/passive.json.tmp"
mv "$checkout/passive.json.tmp" "$out/passive.json"
python3 "$suite/verdict.py" product "$revision" "$out/passive.json" "$policy" > "$out/verdict.json"
