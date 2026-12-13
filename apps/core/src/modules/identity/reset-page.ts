import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

export const passwordResetPagePath = '/account/reset-password';

const script = String.raw`
const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const token = /^#token=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
// Keep the credential in this page's memory without adding it to browser history.
if (location.hash) history.replaceState(null, '', location.pathname);

if (token) {
  form.hidden = false;
  status.textContent = 'Nhập mật khẩu mới cho tài khoản của bạn.';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  if (!token || button.disabled) return;
  const password = document.getElementById('password').value;
  if ([...password].length < 15 || [...password].length > 128) {
    status.textContent = 'Mật khẩu cần có từ 15 đến 128 ký tự.';
    return;
  }
  if (password !== document.getElementById('confirmation').value) {
    status.textContent = 'Mật khẩu xác nhận chưa khớp.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Đang đặt lại mật khẩu…';
  try {
    const response = await fetch('/api/v1/password-resets', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({token, newPassword: password}),
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    if (response.status === 204 || response.status === 400 || response.status === 410) {
      form.reset();
      form.hidden = true;
      status.textContent = response.status === 204
        ? 'Đã đặt lại mật khẩu. Hãy mở ứng dụng và đăng nhập bằng mật khẩu mới.'
        : 'Liên kết không còn dùng được. Hãy yêu cầu thư mới trong ứng dụng.';
    } else status.textContent = 'Chưa nhận được kết quả. Hãy thử lại hoặc kiểm tra mật khẩu mới trong ứng dụng.';
  } catch {
    status.textContent = 'Chưa nhận được kết quả. Hãy thử lại hoặc kiểm tra mật khẩu mới trong ứng dụng.';
  } finally {
    button.disabled = false;
  }
});
`;
const style = `
  body { font: 16px/1.5 system-ui, sans-serif; color: #291e2c; background: #fbf8f7; }
  main { max-width: 30rem; margin: 2rem auto; padding: 0 1rem; }
  form { padding: 1.25rem; border: 1px solid #e9dfe5; border-radius: 1rem; background: #fff; }
  input, button { box-sizing: border-box; width: 100%; min-height: 3rem; font: inherit; }
  input { padding: .5rem; margin: .25rem 0 1rem; }
  button { background: #92294c; color: #fff; border: 0; border-radius: .75rem; }
  button:disabled { opacity: .6; }
`;
const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Đặt lại mật khẩu · Campus Lost &amp; Found</title><style>${style}</style></head>
<body><main><h1>Đặt lại mật khẩu</h1>
<p role="status">Hãy mở lại liên kết trong thư, hoặc dùng mã 6 số tại mục Quên mật khẩu trong ứng dụng.</p>
<form hidden>
<label for="password">Mật khẩu mới</label>
<input id="password" autocomplete="new-password" type="password" required>
<label for="confirmation">Xác nhận mật khẩu mới</label>
<input id="confirmation" autocomplete="new-password" type="password" required>
<button type="submit">Đặt lại mật khẩu</button>
</form></main><script>${script}</script></body></html>`;

const hash = (source: string) => createHash('sha256').update(source).digest('base64');
const csp = `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`;

export function registerPasswordResetPage(app: FastifyInstance, fingerprints: string | undefined) {
  const certificates = (fingerprints ?? '').split(',').map(value => value.trim().toUpperCase()).filter(Boolean);
  if (certificates.some(value => !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value))) {
    throw new Error('LF_ANDROID_APP_LINK_CERT_SHA256 must contain colon-delimited SHA-256 fingerprints');
  }
  app.get('/.well-known/assetlinks.json', async (_request, reply) =>
    reply.header('Cache-Control', 'public, max-age=300').send(certificates.length ? [{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app', package_name: 'vn.campus.lostfound.staging',
        sha256_cert_fingerprints: certificates,
      },
    }] : []));
  app.get(passwordResetPagePath, async (_request, reply) => reply.header('Cache-Control', 'no-store')
    .header('Content-Security-Policy', csp).header('Referrer-Policy', 'no-referrer')
    .header('X-Content-Type-Options', 'nosniff').type('text/html; charset=utf-8').send(html));
}
