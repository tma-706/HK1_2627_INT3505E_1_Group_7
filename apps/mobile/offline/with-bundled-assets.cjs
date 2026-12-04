const { cp, rm } = require('node:fs/promises');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withBundledAssets(config) {
  return withDangerousMod(config, ['android', async config => {
    const { projectRoot, platformProjectRoot } = config.modRequest;
    for (const directory of ['campus-map', 'demo-posts']) {
      const destination = path.join(platformProjectRoot, 'app/src/main/assets', directory);
      await rm(destination, { recursive: true, force: true });
      await cp(path.join(projectRoot, 'assets', directory), destination, { recursive: true });
    }
    return config;
  }]);
};
