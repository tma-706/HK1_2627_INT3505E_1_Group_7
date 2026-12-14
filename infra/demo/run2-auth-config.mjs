import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

function readEnv(path) {
  const file = new URL(path, import.meta.url);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
}

const mobile = readEnv('../../apps/mobile/.env.local');
const auth = { ...readEnv('../../.local/run2-demo/auth.env'), ...process.env };
const googleClientId = auth.LF_GOOGLE_WEB_CLIENT_ID ?? auth.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
  ?? mobile.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';

if (googleClientId && !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
  throw new Error('Google Web Client ID của Run 2 không hợp lệ.');
}

if (process.argv[2] === 'google') {
  console.log(googleClientId);
} else {
  const { LF_RESEND_API_KEY = '', LF_RESEND_FROM_EMAIL = '' } = auth;
  if (Boolean(LF_RESEND_API_KEY) !== Boolean(LF_RESEND_FROM_EMAIL)) {
    throw new Error('Cần cấu hình cả LF_RESEND_API_KEY và LF_RESEND_FROM_EMAIL cho Run 2.');
  }
  console.log(JSON.stringify({ LF_GOOGLE_WEB_CLIENT_ID: googleClientId, LF_RESEND_API_KEY, LF_RESEND_FROM_EMAIL }));
}
