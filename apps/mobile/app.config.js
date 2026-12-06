const origin = process.env.EXPO_PUBLIC_GATEWAY_URL ?? '';
if (!/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
  throw new Error('EXPO_PUBLIC_GATEWAY_URL must be the Core HTTPS origin.');
}
new URL(origin);

module.exports = {
  name: 'Campus Lost & Found Staging',
  slug: 'campus-lost-found',
  scheme: ['campus-lost-found-staging', 'campus-lost-found'],
  version: '0.1.3',
  android: {
    package: 'vn.campus.lostfound.staging',
    allowBackup: false,
    versionCode: 4,
    permissions: ['android.permission.INTERNET'],
  },
  ios: { bundleIdentifier: 'vn.campus.lostfound' },
  plugins: [
    // Android needs byte-range reads from assets for the bundled PMTiles source.
    ['@maplibre/maplibre-react-native', { android: { nativeVersion: '13.8.0' } }],
    './native/with-campus-map.cjs',
    './native/with-staging-session.cjs',
    ['expo-image-picker', {
      photosPermission: 'Cho phép chọn ảnh đại diện từ thư viện.',
      cameraPermission: false,
      microphonePermission: false,
    }],
  ],
};
