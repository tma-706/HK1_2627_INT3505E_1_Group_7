const verification = new URL(process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL
  || 'campus-lost-found://verify-email');
if (!/^https:\/\/[^/?#@\\\s]+\/?$/i.test(process.env.EXPO_PUBLIC_GATEWAY_URL?.trim() || '')) {
  throw new Error('EXPO_PUBLIC_GATEWAY_URL must be an HTTPS origin for the Android build');
}
if (verification.username || verification.password || verification.search || verification.hash
  || (verification.protocol !== 'https:' && verification.href !== 'campus-lost-found://verify-email')) {
  throw new Error('Invalid EXPO_PUBLIC_VERIFICATION_LINK_URL');
}

module.exports = {
  name: 'Campus Lost & Found',
  slug: 'campus-lost-found',
  scheme: 'campus-lost-found',
  version: '0.1.0',
  android: {
    package: 'vn.campus.lostfound',
    allowBackup: false,
    permissions: ['android.permission.INTERNET'],
    ...(verification.protocol === 'https:' && {
      intentFilters: [{
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: verification.hostname, path: verification.pathname }],
        category: ['BROWSABLE', 'DEFAULT'],
      }],
    }),
  },
  ios: { bundleIdentifier: 'vn.campus.lostfound' },
  plugins: [
    // Android needs byte-range reads from assets for the bundled PMTiles source.
    ['@maplibre/maplibre-react-native', { android: { nativeVersion: '13.8.0' } }],
    './plugins/with-campus-map.cjs',
    ...(process.env.LF_ANDROID_GATEWAY_CA ? ['./plugins/with-local-gateway-ca.cjs'] : []),
    ['expo-image-picker', {
      photosPermission: 'Cho phép chọn ảnh đại diện từ thư viện.',
      cameraPermission: false,
      microphonePermission: false,
    }],
  ],
};
