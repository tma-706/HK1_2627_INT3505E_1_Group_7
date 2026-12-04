#!/usr/bin/env bash
set -euo pipefail

artifacts=${STAGING_ARTIFACTS:?Set STAGING_ARTIFACTS to the staging artifact directory}
package=vn.campus.lostfound.offline
hierarchy="$artifacts/feed.xml"

capture() {
  adb exec-out screencap -p > "$artifacts/emulator.png" || true
  adb logcat -d -t 500 > "$artifacts/logcat.txt" || true
}
trap capture EXIT

adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell svc wifi disable
adb shell svc data disable
test "$(adb shell settings get global wifi_on | tr -d '\r')" = 0
test "$(adb shell settings get global mobile_data | tr -d '\r')" = 0
adb install "$artifacts/campus-lost-found-staging-x86_64.apk"
adb shell am start -W -n "$package/.MainActivity"

for attempt in {1..15}; do
  if adb shell uiautomator dump /sdcard/staging-feed.xml >/dev/null &&
    adb pull /sdcard/staging-feed.xml "$hierarchy" >/dev/null &&
    grep -Fq 'Bảng tin' "$hierarchy" &&
    grep -Fq 'Chùm chìa khóa móc xanh' "$hierarchy" &&
    grep -Fq "package=\"$package\"" "$hierarchy"; then
    echo 'The offline SQLite feed shows the seeded post.'
    exit 0
  fi
  sleep 2
done

echo 'The seeded feed did not appear on the offline Android emulator.' >&2
exit 1
