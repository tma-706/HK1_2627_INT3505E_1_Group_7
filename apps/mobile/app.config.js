const origin = process.env.EXPO_PUBLIC_GATEWAY_URL;
if (!origin || !/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
  throw new Error('EXPO_PUBLIC_GATEWAY_URL must be the HTTPS origin of Core.');
}
new URL(origin);
const integration = process.env.LF_MOBILE_INTEGRATION === '1';
const localCa = process.env.LF_ANDROID_GATEWAY_CA;
if (localCa && !integration) throw new Error('Local CA is only permitted in the separate integration application.');

module.exports = {
  name: integration ? 'Campus Lost & Found Integration' : 'Campus Lost & Found Staging',
  slug: 'campus-lost-found',
  scheme: ['campus-lost-found-staging', 'campus-lost-found'],
  version: '0.1.3',
  android: {
    package: integration ? 'vn.campus.lostfound.integration' : 'vn.campus.lostfound.staging',
    allowBackup: false,
    versionCode: 4,
    permissions: ['android.permission.INTERNET'],
  },
  ios: { bundleIdentifier: 'vn.campus.lostfound' },
  plugins: [
    ...(localCa ? [['./plugins/with-integration-ca.cjs', { caPath: localCa, host: new URL(origin).hostname }]] : []),
    // Android needs byte-range reads from assets for the bundled PMTiles source.
    ['@maplibre/maplibre-react-native', { android: { nativeVersion: '13.8.0' } }],
    './plugins/with-campus-map.cjs',
    './plugins/with-session-storage.cjs',
    ['expo-image-picker', {
      photosPermission: 'Cho phép chọn ảnh đại diện từ thư viện.',
      cameraPermission: false,
      microphonePermission: false,
    }],
  ],
};
