#!/usr/bin/env bash
set -euo pipefail

umask 077
work=$(mktemp -d)
proxy_pid=
media_port=${LF_MEDIA_HTTPS_PORT:-8444}
media_forwarded=false
photo=/sdcard/Pictures/lf-e2e-photo.jpg
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
cleanup() {
  if [[ -n "$proxy_pid" ]]; then
    kill "$proxy_pid" 2>/dev/null || true
    wait "$proxy_pid" 2>/dev/null || true
  fi
  if [[ "$media_forwarded" == true ]]; then
    adb reverse --remove "tcp:$media_port" >/dev/null || true
  fi
  adb shell rm -f "$photo" >/dev/null || true
  adb shell settings delete system font_scale >/dev/null || true
  rm -f "$work/fixtures.json" "$work/drop-response" "$work/response-dropped" "$work/fail-next-read"
  rmdir "$work"
}
trap cleanup EXIT

node tests/e2e/android/support/prepare-android-uc.mjs "$work/fixtures.json"
node tests/e2e/android/support/android-uc-proxy.mjs "$work" &
proxy_pid=$!
curl --retry 10 --retry-connrefused --fail --silent --show-error --max-time 5 \
  --cacert .local/tls/gateway-ca.crt 'https://127.0.0.1:8445/api/v1/posts?limit=1' >/dev/null

adb reverse "tcp:$media_port" "tcp:$media_port"
media_forwarded=true
adb install -r "${LF_ANDROID_TEST_APK:-apps/mobile/android/app/build/outputs/apk/release/app-release.apk}"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb push tests/integration/photo.jpg "$photo" >/dev/null
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$photo" >/dev/null
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put system font_scale 1.2
if [[ -n "${STAGING_ARTIFACTS:-}" ]]; then
  python3 tests/e2e/android/support/android-uc.py "$work" "$STAGING_ARTIFACTS/android-uc-results.json"
else
  python3 tests/e2e/android/support/android-uc.py "$work"
fi
