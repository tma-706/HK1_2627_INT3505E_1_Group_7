const { withGradleProperties } = require('expo/config-plugins');

module.exports = function withOfflinePassword(config) {
  return withGradleProperties(config, config => {
    const key = 'expo.inlineModules.watchedDirectories';
    const existing = config.modResults.find(entry => entry.type === 'property' && entry.key === key);
    if (existing) {
      const paths = JSON.parse(existing.value);
      existing.value = JSON.stringify([...new Set([...paths, './offline/native'])]);
    } else {
      config.modResults.push({ type: 'property', key, value: JSON.stringify(['./offline/native']) });
    }
    return config;
  });
};
