const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { copyFile, mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');

module.exports = function withIntegrationCa(config, { caPath, host }) {
  if (!/^[a-z0-9.:-]+$/i.test(host)) throw new Error('Invalid integration gateway host');
  const metroAlias = host === '127.0.0.1'
    ? '\n    <domain includeSubdomains="false">localhost</domain>'
    : '';
  config = withAndroidManifest(config, config => {
    const application = config.modResults.manifest.application[0];
    application.$['android:networkSecurityConfig'] = '@xml/integration_network_security';
    return config;
  });
  return withDangerousMod(config, ['android', async config => {
    const res = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res');
    await mkdir(path.join(res,'raw'),{recursive:true});
    await mkdir(path.join(res,'xml'),{recursive:true});
    await copyFile(path.resolve(config.modRequest.projectRoot,caPath),path.join(res,'raw/integration_gateway_ca.crt'));
    // Cleartext is scoped to the development host for Metro only. Core URLs remain HTTPS.
    await writeFile(path.join(res,'xml/integration_network_security.xml'),`<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">${host}</domain>${metroAlias}
    <trust-anchors><certificates src="system"/><certificates src="@raw/integration_gateway_ca"/></trust-anchors>
  </domain-config>
</network-security-config>`);
    return config;
  }]);
};
