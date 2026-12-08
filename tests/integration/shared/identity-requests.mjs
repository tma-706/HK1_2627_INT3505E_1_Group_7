import { bodyCheck, check, eq, problem, read, request, same, save, write, variable, emailLink, mailbox } from '../postman.mjs';
import { image, media } from '../media.mjs';

export const sessions = 'auth/sessions';
export const current = sessions + '/current';
const verification = 'Xác thực email Campus Lost & Found';
export const reset = 'Đặt lại mật khẩu Campus Lost & Found';
export const credentials = (email, password = 'password') => ({ email: variable(email), password: variable(password) });
export const receipt = bodyCheck(eq('Object.keys(body).sort()', ['receivedAt', 'requestId', 'status']), eq('body.status', 'received'));
const retry = "pm.expect(Number(pm.response.headers.get('Retry-After'))).to.be.within(1, 900);";

export function login(name, email, token, password) {
  return write(name, 'POST', sessions, 200, credentials(email, password), undefined,
    bodyCheck(eq('body.role', 'member'), eq('body.tokenType', 'Bearer'),
      "pm.expect(body.accessToken).to.match(/^[A-Za-z0-9_-]{43}$/);",
      save(token, 'body.accessToken'), save(token + 'Account', 'body.accountId')));
}

export function register(name, email) {
  return write(name, 'POST', 'accounts', 202, credentials(email), undefined,
    check(receipt, save(email + 'Receipt', 'body.requestId')));
}

export function verify(email) {
  const link = email + 'Link';
  return write('Mở liên kết xác thực có hiệu lực 15 phút', 'POST', 'email-verifications', 204,
    { token: variable(link) }, undefined, undefined, emailLink(email, verification, link, '15 phút'));
}

export const member = (email, token) => [register('Đăng ký tài khoản thử', email), verify(email), login('Đăng nhập tài khoản thử', email, token)];

export function resend(path, email, error) {
  return [1, 2, 3, 4].map(attempt => write('Gửi yêu cầu lần ' + attempt, 'POST', path, attempt === 4 ? 429 : 202,
    { email: variable(email) }, undefined, attempt === 4 ? check(problem(error), retry) : receipt));
}

export const securityMail = {
  'Nhận email bảo mật sau khi đổi mật khẩu': [
    request('Thư bảo mật không chứa mật khẩu cũ hoặc mới', 'GET', '{{mailbox}}/api/v1/message/{{securityMail}}', 200, {
      direct: true,
      before: mailbox('emailA', 'Mật khẩu của bạn đã được đổi', 'pm.variables.set("securityMail", mail.ID);'),
      test: bodyCheck("pm.expect(body.Text).not.to.include(pm.variables.get('password'));",
        "pm.expect(body.Text).not.to.include(pm.variables.get('newPassword'));"),
    }),
  ],
};

export function avatar(descriptor) {
  return [
    ...media('avatar', 'me/uploads', { ...descriptor, purpose: 'avatar' }),
    write('A dùng ảnh đã xử lý làm ảnh đại diện', 'PATCH', 'me/profile', 200,
      { avatarUploadId: '{{avatarUpload}}' }, 'memberA', bodyCheck(save('avatarUrl', 'body.avatarUrl'))),
    read('A đọc lại hồ sơ và URL của ảnh được chọn', 'me/profile', 200, 'memberA',
      bodyCheck(same('body.avatarUrl', 'avatarUrl'))),
    image('Người xem tải ảnh đại diện công khai', '{{avatarUrl}}'),
  ];
}
