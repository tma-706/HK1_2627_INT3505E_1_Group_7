const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

module.exports = function withPostShare(config) {
  config = withAndroidManifest(config, config => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    const authority = '${applicationId}.postshare';
    application.provider ??= [];
    if (!application.provider.some(provider => provider.$['android:authorities'] === authority)) {
      application.provider.push({
        $: {
          'android:name': 'vn.campus.lostfound.local.PostShareProvider',
          'android:authorities': authority,
          'android:exported': 'false',
          'android:grantUriPermissions': 'true',
        },
        'meta-data': [{
          $: { 'android:name': 'android.support.FILE_PROVIDER_PATHS', 'android:resource': '@xml/post_share_paths' },
        }],
      });
    }
    return config;
  });

  return withDangerousMod(config, ['android', async config => {
    const directory = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'post_share_paths.xml'),
      '<paths><cache-path name="attachments" path="post-share/" /></paths>\n');
    return config;
  }]);
};
