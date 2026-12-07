const { cp, rm } = require('node:fs/promises');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withCampusMap(config) {
  return withDangerousMod(config, ['android', async config => {
    const { projectRoot, platformProjectRoot } = config.modRequest;
    const destination = path.join(platformProjectRoot, 'app/src/main/assets/campus-map');
    await rm(destination, { recursive: true, force: true });
    await cp(path.join(projectRoot, 'assets/campus-map'), destination, { recursive: true });
    return config;
  }]);
};
