#!/usr/bin/env bash
set -euo pipefail

umask 077
work=$(mktemp -d)
proxy_pid=
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
cleanup() {
  if [[ -n "$proxy_pid" ]]; then
    kill "$proxy_pid" 2>/dev/null || true
    wait "$proxy_pid" 2>/dev/null || true
  fi
  adb shell settings delete system font_scale >/dev/null || true
  rm -f "$work/fixtures.json" "$work/drop-response" "$work/response-dropped"
  rmdir "$work"
}
trap cleanup EXIT

node tests/e2e/android/support/prepare-android-uc.mjs "$work/fixtures.json"
node tests/e2e/android/support/android-uc-proxy.mjs "$work" &
proxy_pid=$!
curl --retry 10 --retry-connrefused --fail --silent --show-error --max-time 5 \
  --cacert .local/tls/gateway-ca.crt 'https://127.0.0.1:8445/api/v1/posts?limit=1' >/dev/null

adb install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put system font_scale 1.2
python3 tests/e2e/android/support/android-uc.py "$work"
