#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
out=$(realpath "$PERF_MOBILE_RESULTS")
fixture=$(mktemp)
trap 'rm -f "$fixture"; adb exec-out screencap -p > "$out/screen.png" || true; adb shell uiautomator dump /sdcard/lf-mobile-window.xml >/dev/null 2>&1 && adb pull /sdcard/lf-mobile-window.xml "$out/window.xml" >/dev/null 2>&1 || true' EXIT

node "$root/tests/performance/mobile-android/prepare.mjs" "$fixture"
email=$(jq -er .email "$fixture")
password=$(jq -er .password "$fixture")
adb shell getprop ro.build.fingerprint > "$out/android-build.txt"
adb shell wm size >> "$out/android-build.txt"
adb shell wm density >> "$out/android-build.txt"

android="$root/apps/mobile/android/app/build/outputs/apk"
adb install -r "$android/release/app-release.apk"
adb install -r -t "$android/androidTest/release/app-release-androidTest.apk"
instrumentation_status=0
adb shell am instrument -w -r \
  -e class vn.campus.lostfound.MobilePerformanceTest \
  -e email "$email" -e password "$password" -e samples "$PERF_MOBILE_SAMPLES" \
  vn.campus.lostfound.test/androidx.test.runner.AndroidJUnitRunner | tee "$out/instrumentation.log" || instrumentation_status=$?
node "$root/tests/performance/mobile-android/report.mjs" "$out" "$PERF_MOBILE_SAMPLES"
exit "$instrumentation_status"
