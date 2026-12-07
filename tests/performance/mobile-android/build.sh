#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
native="$root/apps/mobile/android"
test_dir="$root/tests/performance/mobile-android"
export EXPO_PUBLIC_GATEWAY_URL=https://10.0.2.2:8443
export EXPO_PUBLIC_MOBILE_PERF=1
export EXPO_NO_DOTENV=1

cd "$root/apps/mobile"
npx --no-install expo prebuild --platform android --no-install --clean
cd "$native"

bash "$root/tests/support/android-emulator-tls.sh" "$root/.local/tls/gateway-ca.crt" "$native"
mkdir -p app/src/androidTest/java/vn/campus/lostfound
cp "$test_dir/MobilePerformanceTest.java" app/src/androidTest/java/vn/campus/lostfound/
cat "$test_dir/android-test.gradle" >> app/build.gradle
./gradlew :app:assembleRelease :app:assembleReleaseAndroidTest --build-cache --max-workers=2 \
    -Pandroid.enableMinifyInReleaseBuilds=false -Pandroid.enableShrinkResourcesInReleaseBuilds=false \
    -PreactNativeArchitectures="${PERF_ANDROID_ABI:-x86_64}" -Dorg.gradle.jvmargs='-Xmx3g -XX:MaxMetaspaceSize=768m'
./gradlew --stop
