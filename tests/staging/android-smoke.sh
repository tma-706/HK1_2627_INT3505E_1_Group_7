#!/usr/bin/env bash
set -euo pipefail

artifacts=${STAGING_ARTIFACTS:?Set STAGING_ARTIFACTS to the staging artifact directory}
package=vn.campus.lostfound.offline
hierarchy="$artifacts/feed.xml"

trap '
  adb exec-out screencap -p > "$artifacts/emulator.png" || true
  adb logcat -d -t 500 > "$artifacts/logcat.txt" || true
  adb logcat -d -b crash > "$artifacts/android-crash.log" || true
  adb logcat -d -b events -s am_anr > "$artifacts/android-anr.log" || true
' EXIT

adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard

user_ready=false
for _ in {1..30}; do
  if adb shell am get-started-user-state 0 | tr -d '\r' | grep -Fxq RUNNING_UNLOCKED; then
    user_ready=true
    break
  fi
  sleep 2
done
if [[ "$user_ready" != true ]]; then
  echo 'Android did not unlock the emulator user.' >&2
  exit 1
fi

# Keep unattended system dialogs, including Quickstep ANRs, off the test screen.
adb shell settings put secure anr_show_background 0
adb shell settings put global hide_error_dialogs 1
adb shell wm size 720x1600
adb shell wm density 280

adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
offline=false
for _ in {1..15}; do
  if [[ "$(adb shell settings get global wifi_on | tr -d '\r')" == 0 &&
    "$(adb shell settings get global airplane_mode_on | tr -d '\r')" == 1 ]]; then
    offline=true
    break
  fi
  sleep 1
done
if [[ "$offline" != true ]]; then
  echo 'Android did not enable airplane mode with Wi-Fi off.' >&2
  exit 1
fi
echo 'Airplane mode is enabled and Wi-Fi is off.'

adb install "$artifacts/campus-lost-found-staging-x86_64.apk"
launcher=$(adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN \
  -c android.intent.category.LAUNCHER "$package" | tail -n 1 | tr -d '\r')
[[ "$launcher" == "$package/"* ]] || {
  echo "Android did not resolve a launcher activity for $package." >&2
  exit 1
}
adb shell am start -W -n "$launcher"

for _ in {1..15}; do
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
