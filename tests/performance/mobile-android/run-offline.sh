#!/usr/bin/env bash
set -euo pipefail

results=${MOBILE_PERF_RESULTS:?}
package=vn.campus.lostfound.offline
mkdir -p "$results"
# Keep raw evidence even when installing or running the instrumentation APK fails.
touch "$results/instrumentation.log"
status=0
sha256sum "$STAGING_ARTIFACTS/campus-lost-found-staging-x86_64.apk" | cut -d ' ' -f 1 > "$results/apk-sha256.txt"
{
  adb shell getprop ro.build.fingerprint
  adb shell wm size
  adb shell wm density
} > "$results/android-build.txt"
adb install -t "$RUNNER_TEMP/campus-lost-found-android-test.apk" 2>&1 | tee "$results/instrumentation.log" || status=$?
if [[ "$status" == 0 ]]; then
  adb shell am instrument -w -r \
    -e class vn.campus.lostfound.OfflineMobilePerformanceTest -e samples "$MOBILE_PERF_SAMPLES" \
    "$package.test/androidx.test.runner.AndroidJUnitRunner" | tee -a "$results/instrumentation.log" || status=$?
fi
adb logcat -d -b events -s am_anr > "$results/android-anr.log" || true
adb exec-out screencap -p > "$results/screen.png" || true
node tests/performance/mobile-android/report.mjs "$results" "$MOBILE_PERF_SAMPLES" --offline || status=$?
exit "$status"
