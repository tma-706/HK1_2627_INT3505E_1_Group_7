import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const apiPrefix = '/api/v1/';
const resendUrl = new URL('https://api.resend.com/emails?limit=100');
const resetSubject = 'Đặt lại mật khẩu Campus Lost & Found';

class CheckError extends Error {}

function check(condition, message) {
  if (!condition) throw new CheckError(message);
}

function required(name) {
  const value = process.env[name];
  check(value, `Thiếu biến ${name}`);
  return value;
}

async function request(label, url, { statuses = [200], timeout = 15_000, ...options } = {}) {
  let response;
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new CheckError(`${label}: lỗi HTTPS hoặc hết thời gian chờ`);
  }
  if (!statuses.includes(response.status)) {
    await response.body?.cancel();
    throw new CheckError(`${label}: HTTP ${response.status}, cần ${statuses.join(' hoặc ')}`);
  }
  return response;
}

async function json(label, response) {
  try {
    return await response.json();
  } catch {
    throw new CheckError(`${label}: phản hồi JSON không hợp lệ`);
  }
}

async function poll(label, find) {
  const deadline = performance.now() + 90_000;
  while (performance.now() < deadline) {
    const result = await find();
    if (result) return result;
    await delay(2_000);
  }
  throw new CheckError(`${label}: chưa thấy kết quả sau 90 giây`);
}

function coreApi(origin) {
  return async (label, path, { token, body, statuses, headers, method = body ? 'POST' : 'GET' } = {}) => {
    const response = await request(label, new URL(apiPrefix + path, origin), {
      method, statuses,
      headers: {
        ...headers,
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    if (response.status === 204) return;
    return json(label, response);
  };
}

async function signIn(api, actor) {
  const email = required(`LF_DEPLOYMENT_${actor}_EMAIL`);
  const password = required(`LF_DEPLOYMENT_${actor}_PASSWORD`);
  const session = await api(`Đăng nhập ${actor}`, 'auth/sessions', { body: { email, password } });
  check(session.role === 'member' && session.accountId && session.accessToken, 'Cần phiên của thành viên thử nghiệm');
  return session;
}

function mediaUrl(origin, value, path) {
  const url = URL.parse(value);
  check(url?.origin === origin && url.pathname === path, 'Core chưa trả URL media Supabase của môi trường đích');
  return url;
}

async function checkStorage(api, origin, token) {
  const title = `Deployment smoke ${randomUUID()}`;
  const draft = await api('Tạo bản nháp Lost', 'post-drafts', {
    token, statuses: [201],
    body: { type: 'lost', title, description: 'Dữ liệu kiểm thử deployment', occurredAt: new Date().toISOString() },
  });
  check(draft.draftId, 'Core thiếu ID bản nháp Lost');
  const draftPath = 'post-drafts/' + encodeURIComponent(draft.draftId);
  const stored = await api('Đọc lại bản nháp Lost', draftPath, { token });
  check(stored.draftId === draft.draftId && stored.title === title, 'Bản nháp chưa được lưu đúng');

  const bytes = await readFile(new URL('../integration/photo.jpg', import.meta.url));
  const contentType = 'image/jpeg';
  const grant = await api('Cấp quyền upload ảnh nháp', draftPath + '/uploads', {
    token, statuses: [201], headers: { 'Idempotency-Key': randomUUID() },
    body: { contentType, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
  });
  check(grant.uploadId && grant.method === 'POST' && grant.formFields, 'Grant upload thiếu dữ liệu');
  const path = 'uploads/' + encodeURIComponent(grant.uploadId);
  const url = mediaUrl(origin, grant.uploadUrl, '/_media/upload');
  const form = new FormData();
  for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
  form.append('file', new Blob([bytes], { type: contentType }), 'deployment-smoke.jpg');
  const upload = await request('Ghi ảnh vào Supabase Storage', url, { method: 'POST', body: form, statuses: [204] });
  const objectVersion = upload.headers.get('x-amz-version-id');
  await upload.body?.cancel();
  await api('Xác nhận upload', path + '/confirmations', { token, statuses: [202], body: objectVersion ? { objectVersion } : {} });

  const result = await poll('Worker xử lý ảnh', async () => {
    const state = await api('Đọc trạng thái upload', path, { token });
    check(state.uploadId === grant.uploadId, 'Trạng thái trả về sai ID upload');
    if (state.status === 'ready') return state;
    check(state.status === 'processing', 'Upload đã dừng trước khi ảnh sẵn sàng');
  });
  const preview = await request('Đọc ảnh đã xử lý', mediaUrl(origin, result.previewUrl, '/_media/preview'));
  check(preview.headers.get('content-type') === 'image/webp', 'Bản xem trước thiếu Content-Type image/webp');
  const image = Buffer.from(await preview.arrayBuffer());
  check(image.length > 12 && image.toString('ascii', 0, 4) === 'RIFF' &&
    image.toString('ascii', 8, 12) === 'WEBP', 'Bản xem trước thiếu dữ liệu WebP');
}

async function checkNotifications(api, sender, recipient) {
  const conversation = 'conversations/' + encodeURIComponent(required('LF_DEPLOYMENT_CONVERSATION_ID'));
  const messages = conversation + '/messages';
  await api('Xác nhận người nhận truy cập hội thoại thử nghiệm', conversation, { token: recipient });
  const message = await api('Gửi tin nhắn thử nghiệm', messages, {
    token: sender, statuses: [201], body: { text: `Deployment smoke ${randomUUID()}` },
  });
  check(message.messageId, 'Core thiếu ID tin nhắn');

  async function notifications(token) {
    const inbox = await api('Đọc hộp thông báo', 'me/notifications?limit=50', { token });
    check(Array.isArray(inbox.items), 'Hộp thông báo thiếu danh sách items');
    return inbox.items.filter(item => item.event === 'newMessage' && item.resourceId === message.messageId);
  }

  const found = await poll('Worker giao thông báo tin mới', async () => {
    const matches = await notifications(recipient);
    return matches.length ? matches : null;
  });
  check(found.length === 1 && found[0].notificationId, 'Cần đúng một thông báo cho tin thử nghiệm');
  check((await notifications(sender)).length === 0, 'Người gửi nhận thông báo dành cho người nhận');
  const read = await api('Mở tin nhắn từ mã trong thông báo',
    messages + '/' + encodeURIComponent(found[0].resourceId), { token: recipient });
  check(read.messageId === message.messageId && read.text === message.text, 'Thông báo trỏ sai tin nhắn');
}

async function checkResend(api) {
  const email = required('LF_DEPLOYMENT_MAILBOX_EMAIL').trim().toLowerCase();
  const from = required('LF_DEPLOYMENT_RESEND_FROM_EMAIL').trim().toLowerCase();
  const headers = { Authorization: 'Bearer ' + required('LF_DEPLOYMENT_RESEND_API_KEY') };
  async function emails() {
    const result = await json('Resend liệt kê thư', await request('Resend liệt kê thư', resendUrl, { headers }));
    check(Array.isArray(result.data), 'Resend thiếu danh sách email');
    return result.data;
  }

  const previous = new Set((await emails()).map(mail => mail.id));
  const started = Date.now();
  await api('Yêu cầu gửi thư đặt lại mật khẩu', 'password-reset-requests', { statuses: [202], body: { email } });
  await poll('Resend giao email đặt lại mật khẩu', async () => {
    const mail = (await emails()).find(item =>
      !previous.has(item.id) && Date.parse(item.created_at) >= started - 5_000 &&
      item.to?.includes(email) && item.subject === resetSubject &&
      (item.from?.toLowerCase() === from || item.from?.toLowerCase().endsWith(`<${from}>`)));
    if (!mail) return;
    check(!['bounced', 'failed', 'suppressed', 'complained'].includes(mail.last_event),
      'Resend báo lỗi giao thư thử nghiệm');
    return ['delivered', 'opened', 'clicked'].includes(mail.last_event);
  });
}

async function run() {
  const args = process.argv.slice(2);
  const publicOnly = args.length === 1 && args[0] === '--public';
  check(args.length === 0 || publicOnly, 'Cách chạy: npm run test:deployment -- [--public]');
  const target = URL.parse(required('LF_PUBLIC_GATEWAY_ORIGIN'));
  check(target?.protocol === 'https:' && target.href === target.origin + '/', 'Cần HTTPS origin staging');
  const { origin } = target;
  const api = coreApi(origin);
  const checks = [];
  async function step(name, fn) {
    try {
      await fn();
      console.log(`PASS ${name}`);
      checks.push(true);
    } catch (error) {
      console.error(`FAIL ${name} — ${error instanceof CheckError ? error.message : 'Lỗi khi xử lý phản hồi hoặc fixture'}`);
      checks.push(false);
    }
  }

  console.log(`Staging ${origin}`);
  await step('Render HTTPS và readiness', async () => {
    const ready = await json('Readiness', await request('Readiness', origin + '/ready', { timeout: 120_000 }));
    check(ready.status === 'ready', 'Core chưa ready');
  });
  await step('Đọc bảng tin từ PostgreSQL qua Core', async () => {
    const feed = await api('Đọc bảng tin', 'posts?limit=1');
    check(Array.isArray(feed.items), 'Bảng tin thiếu danh sách items');
  });
  if (!publicOnly) {
    const sessions = [];
    try {
      let sender;
      await step('Supabase PostgreSQL và Storage qua Core', async () => {
        sender = await signIn(api, 'SENDER');
        sessions.push(sender);
        await checkStorage(api, origin, sender.accessToken);
      });
      await step('Worker và thông báo trong ứng dụng', async () => {
        check(sender, 'Cần phiên đã đăng nhập của tài khoản gửi');
        const recipient = await signIn(api, 'RECIPIENT');
        sessions.push(recipient);
        check(sender.accountId !== recipient.accountId, 'Cần hai thành viên thử nghiệm khác nhau');
        await checkNotifications(api, sender.accessToken, recipient.accessToken);
      });
      await step('Worker → Resend → máy chủ thư đích', () => checkResend(api));
    } finally {
      for (const { accessToken } of sessions) {
        await step('Thu hồi phiên thử nghiệm', () =>
          api('Đăng xuất', 'auth/sessions/current', { token: accessToken, method: 'DELETE', statuses: [204] }));
      }
    }
  }

  if (checks.includes(false)) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  console.error(error instanceof CheckError ? error.message : 'Không thể chạy deployment smoke');
  process.exitCode = 1;
}
