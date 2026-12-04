const path = require('node:path');
const { AndroidConfig, withDangerousMod } = require('expo/config-plugins');

module.exports = function withDebugMetro(config) {
  return withDangerousMod(config, ['android', async config => {
    const file = path.join(config.modRequest.platformProjectRoot, 'app/src/debug/AndroidManifest.xml');
    const manifest = await AndroidConfig.Manifest.readAndroidManifestAsync(file);
    AndroidConfig.Permissions.ensurePermissions(manifest, ['android.permission.INTERNET']);
    await AndroidConfig.Manifest.writeAndroidManifestAsync(file, manifest);
    return config;
  }]);
};
