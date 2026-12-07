#!/usr/bin/env bash
set -euo pipefail

certificate=${1:?Pass the test gateway CA path}
cd "${2:?Pass the generated Android project path}"
# The CA exists only in the generated CI APK. Trust is scoped to the emulator's host alias.
release_src=app/src/release
mkdir -p "$release_src/res/raw" "$release_src/res/xml"
cp "$certificate" "$release_src/res/raw/lost_found_emulator_ca.crt"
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
