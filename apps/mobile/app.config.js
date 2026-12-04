module.exports = {
  name: 'Campus Lost & Found Offline',
  slug: 'campus-lost-found',
  scheme: 'campus-lost-found-offline',
  version: '0.1.0',
  android: {
    package: 'vn.campus.lostfound.offline',
    allowBackup: false,
    blockedPermissions: ['android.permission.INTERNET'],
  },
  ios: { bundleIdentifier: 'vn.campus.lostfound' },
  plugins: [
    // Android needs byte-range reads from assets for the bundled PMTiles source.
    ['@maplibre/maplibre-react-native', { android: { nativeVersion: '13.8.0' } }],
    './offline/with-bundled-assets.cjs',
    './offline/with-native-password.cjs',
    './offline/with-debug-metro.cjs',
    ['expo-image-picker', {
      photosPermission: 'Cho phép chọn ảnh đại diện từ thư viện.',
      cameraPermission: false,
      microphonePermission: false,
    }],
  ],
};
