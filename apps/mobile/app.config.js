const origin = process.env.EXPO_PUBLIC_GATEWAY_URL ?? '';
if (!/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
  throw new Error('EXPO_PUBLIC_GATEWAY_URL must be the Core HTTPS origin.');
}
new URL(origin);

const pushProject = process.env.LF_EXPO_PROJECT_ID;
const googleServicesFile = process.env.LF_ANDROID_GOOGLE_SERVICES_FILE;
if (Boolean(pushProject) !== Boolean(googleServicesFile)
  || (pushProject && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(pushProject))) {
  throw new Error('Set LF_EXPO_PROJECT_ID and LF_ANDROID_GOOGLE_SERVICES_FILE together for Android push');
}

module.exports = {
  ...(pushProject && { extra: { pushEnabled: true, eas: { projectId: pushProject } } }),
  name: 'Campus Lost & Found Staging',
  slug: 'campus-lost-found',
  scheme: ['campus-lost-found-staging', 'campus-lost-found'],
  version: '0.1.3',
  android: {
    ...(googleServicesFile && { googleServicesFile }),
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
    './native/with-post-share.cjs',
    ...(pushProject ? [['expo-notifications', { defaultChannel: 'campus-updates' }]] : []),
    ['expo-image-picker', {
      photosPermission: 'Cho phép chọn ảnh đại diện từ thư viện.',
      cameraPermission: false,
      microphonePermission: false,
    }],
  ],
};
