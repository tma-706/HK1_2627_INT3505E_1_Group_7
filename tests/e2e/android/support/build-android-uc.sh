#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
export EXPO_PUBLIC_GATEWAY_URL=https://10.0.2.2:8445 EXPO_PUBLIC_TRANSPORT=https EXPO_NO_DOTENV=1
cd "$root/apps/mobile"
npx --no-install expo prebuild --clean --platform android --no-install
cd android

# The disposable APK trusts the local CA for the Core proxy and the reversed object-store port.
release=app/src/release
mkdir -p "$release/res/raw" "$release/res/xml"
cp "$root/.local/tls/gateway-ca.crt" "$release/res/raw/lost_found_emulator_ca.crt"
cat > "$release/res/xml/lost_found_emulator_tls.xml" <<'XML'
<network-security-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">10.0.2.2</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
        <trust-anchors><certificates src="@raw/lost_found_emulator_ca" /></trust-anchors>
    </domain-config>
</network-security-config>
XML
cat > "$release/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/lost_found_emulator_tls" />
</manifest>
XML

./gradlew :app:assembleRelease --build-cache --max-workers=2 \
    -PreactNativeArchitectures="${LF_ANDROID_TEST_ABI:-x86_64}" -Pandroid.enableMinifyInReleaseBuilds=false \
    -Dorg.gradle.jvmargs='-Xmx3g -XX:MaxMetaspaceSize=768m'
./gradlew --stop
