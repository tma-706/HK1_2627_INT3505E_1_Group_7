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

# The CA exists only in the generated CI APK. Trust is scoped to the emulator's host alias.
release_src=app/src/release
mkdir -p "$release_src/res/raw" "$release_src/res/xml" app/src/androidTest/java/vn/campus/lostfound
cp "$root/.local/tls/gateway-ca.crt" "$release_src/res/raw/lost_found_emulator_ca.crt"
cat > "$release_src/res/xml/lost_found_emulator_tls.xml" <<'XML'
<network-security-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">10.0.2.2</domain>
        <trust-anchors><certificates src="@raw/lost_found_emulator_ca" /></trust-anchors>
    </domain-config>
</network-security-config>
XML
cat > "$release_src/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/lost_found_emulator_tls" />
</manifest>
XML

cp "$test_dir/MobilePerformanceTest.java" app/src/androidTest/java/vn/campus/lostfound/
cat "$test_dir/android-test.gradle" >> app/build.gradle
./gradlew :app:assembleRelease :app:assembleReleaseAndroidTest --build-cache --max-workers=2 \
    -Pandroid.enableMinifyInReleaseBuilds=false -Pandroid.enableShrinkResourcesInReleaseBuilds=false \
    -PreactNativeArchitectures="${PERF_ANDROID_ABI:-x86_64}" -Dorg.gradle.jvmargs='-Xmx3g -XX:MaxMetaspaceSize=768m'
./gradlew --stop
