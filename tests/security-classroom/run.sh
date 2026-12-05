#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

root=$(cd "$(dirname "$0")/../.." && pwd)
suite="$root/tests/security-classroom"
assignment=7e41ee8eba72e73a894e566dc69b25eb84a08995
submission=$(git -C "$root" rev-parse HEAD)
mode=${1:-product}
case "$mode" in
  product|synthetic-fail|synthetic-invalid) ;;
  *) echo 'Usage: run.sh [product|synthetic-fail|synthetic-invalid] [new evidence directory]' >&2; exit 2 ;;
esac
out=${2:-"$root/.local/security-classroom-$mode-$(date +%s)-$$"}
mkdir -p "$(dirname "$out")"
mkdir "$out"
out=$(cd "$out" && pwd)

phase=prepare
checkout=''
project=''
finish() {
  local status=$?
  trap - EXIT
  set +e
  if [[ ! -f "$out/verdict.json" ]]; then
    printf '{"verdict":"invalid","reason":"Required evidence unavailable during %s","assignment_sha":"%s","submission_sha":"%s","mode":"%s"}\n' \
      "$phase" "$assignment" "$submission" "$mode" >"$out/verdict.json"
    status=2
  fi
  if [[ -n "$project" ]]; then
    stack_timed 15 ps --all --format 'table {{.Service}}\t{{.State}}\t{{.Status}}' >"$out/services.txt" 2>&1
    stack_timed 35 down --volumes --remove-orphans --timeout 5 >"$out/cleanup.txt" 2>&1
  fi
  [[ -z "$checkout" ]] || rm -rf -- "$checkout"
  cat "$out/verdict.json"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Compose must not load developer credentials or connection overrides.
for variable in ${!LF_@}; do unset "$variable"; done
export LF_IDENTITY_OUTBOX_KEY ZAP_API_KEY CLASSROOM_ADMIN_PASSWORD
export CLASSROOM_BLOCKED_SESSION CLASSROOM_REVOKED_SESSION
LF_IDENTITY_OUTBOX_KEY=$(openssl rand -hex 32)
ZAP_API_KEY=$(openssl rand -hex 24)
CLASSROOM_ADMIN_PASSWORD=$(openssl rand -hex 24)
CLASSROOM_BLOCKED_SESSION=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')
CLASSROOM_REVOKED_SESSION=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')
checkout=$(mktemp -d)
# Keep tracked build inputs readable by the non-root runtime users.
git -C "$root" archive "$assignment" | (umask 022; tar -xf - -C "$checkout")
sh "$checkout/infra/nginx/generate-local-tls.sh" >"$out/tls-setup.txt" 2>&1
chmod a+r "$checkout/.local/tls/gateway-ca.crt"

project="lf-zap-$(openssl rand -hex 6)"
stack() {
  stack_timed 300 "$@"
}
stack_timed() {
  local seconds=$1
  shift
  python3 -c '
import subprocess, sys
try:
    sys.exit(subprocess.run(sys.argv[2:], timeout=int(sys.argv[1])).returncode)
except subprocess.TimeoutExpired:
    print("Docker Compose command timed out", file=sys.stderr)
    sys.exit(124)
' "$seconds" docker compose --env-file /dev/null --project-name "$project" --project-directory "$checkout" \
    -f "$checkout/compose.yaml" -f "$checkout/compose.core.yaml" -f "$suite/compose.yaml" "$@"
}

phase=compose-validation
stack config --services >"$out/compose-services.txt"
phase=build
stack build core worker object-store object-store-init >"$out/build.txt" 2>&1
phase=startup
if ! stack_timed 175 up -d --no-build --wait --wait-timeout 150 nginx media-edge worker mailbox zap >"$out/startup.txt" 2>&1; then
  # Only pre-traffic logs are eligible. They cannot contain journey credentials.
  stack_timed 15 logs --no-color --tail 40 core worker migrate object-store-init nginx media-edge zap >"$checkout/startup-details" 2>&1 || true
  ZAP_API_KEY="$ZAP_API_KEY" LF_IDENTITY_OUTBOX_KEY="$LF_IDENTITY_OUTBOX_KEY" python3 -c '
import os, sys
content = sys.stdin.read()
for name in ("ZAP_API_KEY", "LF_IDENTITY_OUTBOX_KEY"):
    content = content.replace(os.environ[name], "[redacted]")
sys.stdout.write(content)
' <"$checkout/startup-details" >"$out/startup-details.txt"
  exit 2
fi

phase=versions
for service in nginx media-edge core worker db mailbox object-store zap; do
  container=$(stack ps -q "$service")
  docker inspect --format '{{.Config.Image}} {{.Image}}' "$container"
done >"$out/container-images.txt"
stack exec -T core node --version >"$out/node-version.txt"
stack exec -T db postgres --version >"$out/postgres-version.txt"
stack exec -T object-store weed version >"$out/object-store-version.txt"

phase=component
# Isolated app-container processes use the compiled assignment build and its existing test files.
stack cp "$checkout/tests" core:/app/tests
stack cp "$suite/role.test.mjs" core:/app/tests/classroom-role.test.mjs
stack cp "$suite/components.json" core:/tmp/components.json
stack cp "$suite/components.mjs" core:/app/tests/classroom-components.mjs
# Root-level test imports resolve the same dependency tree as Core.
stack exec -T --user root core ln -s /app/apps/core/node_modules /app/node_modules
stack exec -T core node /app/tests/classroom-components.mjs >"$out/components.json"
stack exec -T --user root core unlink /app/node_modules

phase=fixture-setup
fixture_hash=$(stack exec -T -e CLASSROOM_ADMIN_PASSWORD core node --input-type=module -e '
import { hashPassword } from "./dist/modules/identity/credentials.js";
console.log(await hashPassword(process.env.CLASSROOM_ADMIN_PASSWORD));
')
database() {
  stack exec -T db psql -XAtq -v ON_ERROR_STOP=1 -U campus_admin -d campus "$@"
}
if ! database -v "fixture_hash=$fixture_hash" <"$suite/fixtures.sql" >/dev/null 2>&1; then
  printf '%s\n' 'Base classroom fixtures could not be provisioned' >"$out/fixture-setup.txt"
  exit 2
fi
digest() {
  python3 -c 'import hashlib, sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())'
}
if ! database -v "fixture_hash=$fixture_hash" \
    -v "blocked_digest=$(printf %s "$CLASSROOM_BLOCKED_SESSION" | digest)" \
    -v "revoked_digest=$(printf %s "$CLASSROOM_REVOKED_SESSION" | digest)" \
    <"$suite/credential-fixtures.sql" >/dev/null 2>&1; then
  printf '%s\n' 'Credential policy fixtures could not be provisioned' >"$out/fixture-setup.txt"
  exit 2
fi
printf '%s\n' 'Base and credential policy fixtures provisioned' >"$out/fixture-setup.txt"
unset fixture_hash
database <"$suite/credential-state.sql" >"$out/credential-state-before.json"
database <"$suite/state.sql" >"$out/state-before.json"
stack cp "$checkout/docs/api/core/v1/components/schemas" zap:/tmp/classroom-contract
stack cp "$suite/public_contract.py" zap:/tmp/public_contract.py
stack cp "$suite/gateway_log.py" zap:/tmp/gateway_log.py
stack cp "$suite/contract_test.py" zap:/tmp/contract_test.py
stack exec -T zap python3 /tmp/contract_test.py /tmp/classroom-contract >"$out/contract-regression.json"
stack cp "$suite/driver.py" zap:/tmp/classroom-driver.py
stack exec -T core node --input-type=module -e '
import sharp from "sharp";
const image = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#253d82" } })
  .jpeg().withExif({ IFD0: { Artist: "Classroom original fixture" } }).toBuffer();
process.stdout.write(image);
' >"$checkout/.local/classroom-original.jpg"
chmod a+r "$checkout/.local/classroom-original.jpg"
stack cp "$checkout/.local/classroom-original.jpg" zap:/tmp/classroom-original.jpg

phase=passive
set +e
stack exec -T -e CLASSROOM_ADMIN_PASSWORD -e CLASSROOM_BLOCKED_SESSION -e CLASSROOM_REVOKED_SESSION \
  zap python3 /tmp/classroom-driver.py \
  "$mode" "$assignment" "$submission" >"$out/driver.txt" 2>&1
driver_status=$?
set -e
for name in results.json zap-history.json zap-metadata.json zap-report.json media-proof.json; do
  stack cp "zap:/tmp/classroom/$name" "$out/$name" 2>/dev/null || true
done
phase=state-verification
database <"$suite/state.sql" >"$out/state-after.json" || true
database <"$suite/credential-state.sql" >"$out/credential-state-after.json" || true
phase=database-access-verification
if ! database <"$suite/database-access.sql" >"$out/database-access.json" 2>/dev/null; then
  rm -f "$out/database-access.json"
fi
phase=gateway-log-verification
# Raw Gateway logs may contain fixture values if the defensive property fails.
if ! stack_timed 15 logs --no-color --no-log-prefix nginx 2>/dev/null \
    | python3 "$suite/gateway_log.py" >"$out/gateway-log.json"; then
  rm -f "$out/gateway-log.json"
fi
phase=verdict
python3 "$suite/verdict.py" "$out" "$mode" "$assignment" "$submission" "$driver_status"
