const origin = process.env.EXPO_PUBLIC_GATEWAY_URL;
if (!origin || !/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
  throw new Error('EXPO_PUBLIC_GATEWAY_URL must be the HTTPS origin of Core.');
}
new URL(origin);

module.exports = {
  name: 'Lost & Found',
  slug: 'campus-lost-found',
  scheme: ['campus-lost-found-staging', 'campus-lost-found'],
  version: '1.1.2',
  backgroundColor: '#F2EFE8',
  android: {
    package: 'vn.campus.lostfound.staging',
    allowBackup: false,
    versionCode: 22,
    permissions: ['android.permission.INTERNET'],
    blockedPermissions: [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
    ],
  },
  ios: { bundleIdentifier: 'vn.campus.lostfound' },
  plugins: [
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
