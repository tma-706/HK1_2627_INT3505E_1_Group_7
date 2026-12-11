#!/bin/sh
set -eu

repo=$(git rev-parse --show-toplevel)
cd "$repo"
if ! git merge-base --is-ancestor 13b4fdd0 HEAD; then
  echo 'Build staging cần checkout chứa giao diện Android đã duyệt (13b4fdd0 trở lên).' >&2
  exit 1
fi

: "${EXPO_PUBLIC_GATEWAY_URL:?Đặt HTTPS origin của Core staging}"
export EXPO_NO_DOTENV=1
cd apps/mobile
if [ ! -x android/gradlew ]; then
  npx --no-install expo prebuild --platform android --no-install
fi
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures="${LF_ANDROID_ARCH:-arm64-v8a}" \
  -Pandroid.enableMinifyInReleaseBuilds=false
