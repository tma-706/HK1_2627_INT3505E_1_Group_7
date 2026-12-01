#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
out=$(realpath "$PERF_MOBILE_RESULTS")
fixture=$(mktemp)
capture() {
  rm -f "$fixture"
  adb logcat -d -b crash > "$out/android-crash.log" || true
  adb exec-out screencap -p > "$out/screen.png" || true
  if adb shell uiautomator dump /sdcard/lf-mobile-window.xml >/dev/null 2>&1; then
    adb pull /sdcard/lf-mobile-window.xml "$out/window.xml" >/dev/null 2>&1 || true
  fi
}
trap capture EXIT

node "$root/tests/performance/mobile-android/prepare.mjs" "$fixture"
email=$(jq -er .email "$fixture")
password=$(jq -er .password "$fixture")
adb shell getprop ro.build.fingerprint > "$out/android-build.txt"
adb shell wm size >> "$out/android-build.txt"
adb shell wm density >> "$out/android-build.txt"

android="$root/apps/mobile/android/app/build/outputs/apk"
adb logcat -c -b crash
adb install -r "$android/release/app-release.apk"
adb install -r -t "$android/androidTest/release/app-release-androidTest.apk"
instrumentation_status=0
adb shell am instrument -w -r \
  -e class vn.campus.lostfound.MobilePerformanceTest \
  -e email "$email" -e password "$password" -e samples "$PERF_MOBILE_SAMPLES" \
  vn.campus.lostfound.test/androidx.test.runner.AndroidJUnitRunner | tee "$out/instrumentation.log" || instrumentation_status=$?
node "$root/tests/performance/mobile-android/report.mjs" "$out" "$PERF_MOBILE_SAMPLES"
exit "$instrumentation_status"
