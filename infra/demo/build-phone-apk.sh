#!/bin/bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  '') ip="$(ipconfig getifaddr en0)"; variant=Phone ;;
  --emulator) ip=10.0.2.2; variant=Emulator ;;
  *) echo "Dùng: $0 [--emulator]" >&2; exit 2 ;;
esac
export EXPO_PUBLIC_GATEWAY_URL="https://$ip:45933" EXPO_NO_DOTENV=1
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID="$(node infra/demo/run2-auth-config.mjs google)"
export EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
app=apps/mobile/android/app
manifest="$app/src/main/AndroidManifest.xml"
gradle="$app/build.gradle"
backup="$(mktemp -d)"
cp "$manifest" "$backup/manifest"
cp "$gradle" "$backup/gradle"
restore() {
  cp "$backup/manifest" "$manifest"
  cp "$backup/gradle" "$gradle"
  rm -f "$app/src/main/res/raw/lf_phone_demo_ca.crt" "$app/src/main/res/xml/lf_phone_demo_network.xml"
  rm -f "$backup/manifest" "$backup/gradle" "$backup/bundle"
  rmdir "$backup"
}
trap restore EXIT
mkdir -p "$app/src/main/res/"{raw,xml}
cp .local/tls/gateway-ca.crt "$app/src/main/res/raw/lf_phone_demo_ca.crt"
cat > "$app/src/main/res/xml/lf_phone_demo_network.xml" <<EOF
<network-security-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">$ip</domain>
    <trust-anchors><certificates src="@raw/lf_phone_demo_ca"/></trust-anchors>
  </domain-config>
</network-security-config>
EOF
python3 - "$manifest" "$gradle" <<'PY'
from pathlib import Path
import sys
manifest, gradle = map(Path, sys.argv[1:])
s = manifest.read_text()
assert 'android:networkSecurityConfig=' not in s
manifest.write_text(s.replace('<application ', '<application android:networkSecurityConfig="@xml/lf_phone_demo_network" ', 1))
gradle.write_text(gradle.read_text() + """
tasks.matching { it.name == 'createBundleReleaseJsAndAssets' }.configureEach {
    inputs.property('run2Gateway', System.getenv('EXPO_PUBLIC_GATEWAY_URL'))
    inputs.property('run2GoogleClientId', System.getenv('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID') ?: '')
}
""")
PY
(cd apps/mobile/android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -Pandroid.enableMinifyInReleaseBuilds=false)
unzip -p "$app/build/outputs/apk/release/app-release.apk" assets/index.android.bundle > "$backup/bundle"
if ! LC_ALL=C grep -aqF "$EXPO_PUBLIC_GATEWAY_URL" "$backup/bundle"; then
  echo "APK không chứa địa chỉ HTTPS Wi-Fi của Mac." >&2
  exit 1
fi
if [[ -n "$EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID" ]] && ! LC_ALL=C grep -aqF "$EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID" "$backup/bundle"; then
  echo "APK thiếu Google Web Client ID của Run 2." >&2
  exit 1
fi
mkdir -p output/android
apk="output/android/Lost-and-Found-Run2-$variant.apk"
cp "$app/build/outputs/apk/release/app-release.apk" "$apk"
echo "APK: $apk ($EXPO_PUBLIC_GATEWAY_URL)"
