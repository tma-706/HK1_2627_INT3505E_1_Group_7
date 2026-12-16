#!/bin/sh
set -eu

repo=$(git rev-parse --show-toplevel)
cd "$repo"

: "${EXPO_PUBLIC_GATEWAY_URL:?Đặt HTTPS origin của Core staging}"
: "${EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:?Đặt web client ID Google OAuth của Core staging}"
export EXPO_NO_DOTENV=1
cd apps/mobile
if [ ! -x android/gradlew ]; then
  npx --no-install expo prebuild --platform android --no-install
fi
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures="${LF_ANDROID_ARCH:-arm64-v8a}" \
  -Pandroid.enableMinifyInReleaseBuilds=false
