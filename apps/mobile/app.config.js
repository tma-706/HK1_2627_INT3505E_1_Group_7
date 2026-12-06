const transport = process.env.EXPO_PUBLIC_TRANSPORT ?? 'offline';
const staging = transport === 'https';
if (transport !== 'offline' && !staging) throw new Error('EXPO_PUBLIC_TRANSPORT must be offline or https.');
if (staging) {
  const origin = process.env.EXPO_PUBLIC_GATEWAY_URL ?? '';
  if (!/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin) || new URL(origin).origin === 'https://lost-found.invalid') {
    throw new Error('EXPO_PUBLIC_GATEWAY_URL must be the Core HTTPS origin.');
  }
}

module.exports = {
  name: staging ? 'Campus Lost & Found Staging' : 'Campus Lost & Found Offline',
  slug: 'campus-lost-found',
  scheme: staging ? ['campus-lost-found-staging', 'campus-lost-found'] : 'campus-lost-found-offline',
  version: staging ? '0.1.3' : '0.1.0',
  android: {
    package: staging ? 'vn.campus.lostfound.staging' : 'vn.campus.lostfound.offline',
    allowBackup: false,
    ...(staging && { versionCode: 4 }),
    ...(staging ? { permissions: ['android.permission.INTERNET'] } : { blockedPermissions: ['android.permission.INTERNET'] }),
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
