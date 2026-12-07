#!/usr/bin/env bash
set -euo pipefail

artifacts=${STAGING_ARTIFACTS:?Set STAGING_ARTIFACTS to the staging artifact directory}
package=vn.campus.lostfound.staging
gateway=${EXPO_PUBLIC_GATEWAY_URL:?Set EXPO_PUBLIC_GATEWAY_URL to the Core HTTPS origin}
apk=${ANDROID_APK:-"$artifacts/campus-lost-found-staging-x86_64.apk"}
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

adb shell cmd connectivity airplane-mode disable
adb shell svc wifi enable
feed="$artifacts/core-feed.json"
curl --fail --silent --show-error --max-time 120 --proto '=https' \
  "${gateway%/}/api/v1/posts?limit=8" | jq -e '.items | if type == "array" then map(.title | select(type == "string" and length > 0)) else error("Invalid feed response") end' > "$feed"

adb install -r "$apk"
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
    python3 - "$feed" "$hierarchy" "$package" <<'PYTHON'
import json
import sys
from xml.etree import ElementTree

with open(sys.argv[1], encoding="utf-8") as feed:
    titles = json.load(feed)
nodes = [node for node in ElementTree.parse(sys.argv[2]).iter("node") if node.get("package") == sys.argv[3]]
labels = [node.get(key, "") for node in nodes for key in ("text", "content-desc")]
matches_feed = any(title in label for title in titles for label in labels) if titles else "Chưa có bài nhặt nào." in labels
sys.exit(not ("Bảng tin" in labels and matches_feed))
PYTHON
  then
    echo 'The Android feed matches the Core response over HTTPS.'
    exit 0
  fi
  sleep 2
done

echo 'The Android feed did not match the Core response.' >&2
exit 1
