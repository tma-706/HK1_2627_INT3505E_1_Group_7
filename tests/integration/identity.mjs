import { image, media } from './media.mjs';
import { bodyCheck, check, emailLink, eq, get, mailbox, problem, read, request, same, save, variable, write } from './postman.mjs';

const sessions = 'auth/sessions';
const current = sessions + '/current';
const verification = 'Xác thực email Campus Lost & Found';
const reset = 'Đặt lại mật khẩu Campus Lost & Found';
export const credentials = (email, password = 'password') => ({ email: variable(email), password: variable(password) });
const receipt = bodyCheck(eq('Object.keys(body).sort()', ['receivedAt', 'requestId', 'status']), eq('body.status', 'received'));
const retry = "pm.expect(Number(pm.response.headers.get('Retry-After'))).to.be.within(1, 900);";

export function login(name, email, token, password) {
  return write(name, 'POST', sessions, 200, credentials(email, password), undefined,
    bodyCheck(eq('body.role', 'member'), eq('body.tokenType', 'Bearer'),
      "pm.expect(body.accessToken).to.match(/^[A-Za-z0-9_-]{43}$/);",
      save(token, 'body.accessToken'), save(token + 'Account', 'body.accountId')));
}

function register(name, email) {
  return write(name, 'POST', 'accounts', 202, credentials(email), undefined,
    check(receipt, save(email + 'Receipt', 'body.requestId')));
}

function verify(email) {
  const link = email + 'Link';
  return write('Mở liên kết xác thực có hiệu lực 15 phút', 'POST', 'email-verifications', 204,
    { token: variable(link) }, undefined, undefined, emailLink(email, verification, link, '15 phút'));
}

export const member = (email, token) => [register('Đăng ký tài khoản thử', email), verify(email), login('Đăng nhập tài khoản thử', email, token)];

function resend(path, email, error) {
  return [1, 2, 3, 4].map(attempt => write('Gửi yêu cầu lần ' + attempt, 'POST', path, attempt === 4 ? 429 : 202,
    { email: variable(email) }, undefined, attempt === 4 ? check(problem(error), retry) : receipt));
}

export const identity = {
  UC01: {
    'Đăng ký, mở thư xác thực và đăng nhập': [
      register('Đăng ký và nhận biên nhận chung', 'emailA'),
      read('Đọc lại đúng biên nhận đăng ký', 'email-request-status/{{emailAReceipt}}', 200, undefined,
        check(receipt, same('body.requestId', 'emailAReceipt'))),
      write('Email trùng sau chuẩn hóa vẫn nhận biên nhận chung', 'POST', 'accounts', 202,
        credentials('emailAUpper'), undefined, check(receipt,
          'pm.expect(body.requestId).not.to.eql(' + get('emailAReceipt') + ');')),
      write('Từ chối đăng nhập trước xác thực', 'POST', sessions, 403, credentials('emailA'), undefined, problem('FORBIDDEN')),
      verify('emailA'),
      write('Từ chối liên kết xác thực đã dùng', 'POST', 'email-verifications', 410,
        { token: '{{emailALink}}' }, undefined, problem('LINK_NO_LONGER_VALID')),
      login('Đăng nhập được sau xác thực', 'emailA', 'memberA'),
    ],
    'Liên kết xác thực đã quá hạn giữ tài khoản chưa xác thực': [
      write('Từ chối liên kết xác thực đã quá 15 phút', 'POST', 'email-verifications', 410,
        { token: '{{expiredVerifyLink}}' }, undefined, problem('LINK_NO_LONGER_VALID')),
      write('Tài khoản vẫn chưa có quyền đăng nhập', 'POST', sessions, 403, credentials('expiredVerificationEmail'),
        undefined, problem('FORBIDDEN')),
    ],
    'Gửi lại thư xác thực tối đa ba lần và mở được liên kết mới': [
      ...resend('email-verification-requests', 'expiredVerificationEmail', 'VERIFICATION_RESEND_LIMIT'),
      verify('expiredVerificationEmail'),
      login('Đăng nhập được sau khi mở thư gửi lại', 'expiredVerificationEmail', 'resentVerificationSession'),
    ],
  },
  UC02: {
    'Đăng nhập thành viên và đăng xuất thiết bị hiện tại': [
      ...member('emailB', 'memberB'),
      read('Đọc quyền phiên vừa cấp', current, 200, 'memberB', bodyCheck(same('body.accountId', 'memberBAccount'), eq('body.role', 'member'))),
      login('Mở phiên trên thiết bị thứ hai', 'emailB', 'secondB'),
      write('Đăng xuất thiết bị thứ hai', 'DELETE', current, 204, undefined, 'secondB'),
      write('Lặp lại đăng xuất', 'DELETE', current, 204, undefined, 'secondB'),
      read('Phiên đã thu hồi hết quyền', current, 401, 'secondB', problem('SESSION_INVALID')),
      read('Phiên thiết bị đầu vẫn có hiệu lực', current, 200, 'memberB', bodyCheck(same('body.accountId', 'memberBAccount'))),
    ],
    'Sai mật khẩu năm lần và bị khóa 15 phút': [
      ...member('emailLock', 'lockSession'),
      ...[1, 2, 3, 4, 5].map(attempt => write('Nhập sai lần ' + attempt, 'POST', sessions, attempt === 5 ? 429 : 401,
        { email: '{{emailLock}}', password: 'wrong-password' }, undefined,
        attempt === 5 ? check(problem('LOGIN_TEMPORARILY_LOCKED'), eq("pm.response.headers.get('Retry-After')", '900')) : problem('INVALID_CREDENTIALS'))),
      write('Mật khẩu đúng vẫn bị từ chối khi đang khóa', 'POST', sessions, 429, credentials('emailLock'),
        undefined, problem('LOGIN_TEMPORARILY_LOCKED')),
    ],
  },
  UC03: {
    'Dùng liên kết đặt lại một lần và đăng nhập bằng mật khẩu mới': [
      ...member('emailReset', 'resetSession'),
      write('Yêu cầu đặt lại mật khẩu', 'POST', 'password-reset-requests', 202, { email: '{{emailReset}}' },
        undefined, check(receipt, save('resetReceipt', 'body.requestId'))),
      read('Biên nhận không chứa mật khẩu', 'email-request-status/{{resetReceipt}}', 200, undefined, receipt),
      write('Dùng liên kết có hiệu lực 30 phút', 'POST', 'password-resets', 204,
        { token: '{{resetLink}}', newPassword: '{{newPassword}}' }, undefined, undefined,
        emailLink('emailReset', reset, 'resetLink', '30 phút')),
      login('Đăng nhập với mật khẩu mới', 'emailReset', 'resetNewSession', 'newPassword'),
      write('Mật khẩu cũ không đăng nhập được', 'POST', sessions, 401, credentials('emailReset'), undefined, problem('INVALID_CREDENTIALS')),
      write('Dùng lại liên kết bị từ chối', 'POST', 'password-resets', 410,
        { token: '{{resetLink}}', newPassword: '{{password}}' }, undefined, problem('LINK_NO_LONGER_VALID')),
    ],
    'Liên kết đặt lại đã quá hạn giữ mật khẩu cũ': [
      write('Từ chối liên kết đặt lại đã quá 30 phút', 'POST', 'password-resets', 410,
        { token: '{{expiredResetLink}}', newPassword: '{{newPassword}}' }, undefined, problem('LINK_NO_LONGER_VALID')),
      login('Mật khẩu cũ vẫn có hiệu lực', 'expiredResetEmail', 'expiredResetSession'),
    ],
    'Gửi lại thư đặt lại mật khẩu tối đa ba lần': resend('password-reset-requests', 'emailReset', 'PASSWORD_RESET_RESEND_LIMIT'),
  },
  UC04: {
    'Sửa tên hồ sơ chính chủ và đọc lại bằng hai tài khoản': [
      read('Khách không đọc hồ sơ riêng', 'me/profile', 401),
      read('A đọc hồ sơ chính chủ', 'me/profile', 200, 'memberA', bodyCheck(same('body.email', 'emailA'), same('body.accountId', 'memberAAccount'))),
      write('A lưu tên dài đúng một ký tự', 'PATCH', 'me/profile', 200, { displayName: 'A' }, 'memberA',
        bodyCheck(eq('body.displayName', 'A'))),
      write('A lưu tên hiển thị', 'PATCH', 'me/profile', 200, { displayName: 'An Tích Hợp' }, 'memberA'),
      write('Từ chối tên chứa email', 'PATCH', 'me/profile', 400, { displayName: '{{privateEmail}}' }, 'memberA'),
      write('Từ chối đổi tên kèm ảnh ngoài quyền', 'PATCH', 'me/profile', 404,
        { displayName: 'Tên không được lưu', avatarUploadId: '{{missingId}}' }, 'memberA'),
      read('A đọc lại tên đã lưu, không có dữ liệu ghi dở', 'me/profile', 200, 'memberA', bodyCheck(eq('body.displayName', 'An Tích Hợp'))),
      read('B chỉ nhận hồ sơ của B', 'me/profile', 200, 'memberB', bodyCheck(same('body.email', 'emailB'), same('body.accountId', 'memberBAccount'))),
    ],
    'Đổi mật khẩu và thu hồi phiên thiết bị khác': [
      login('A mở phiên trên thiết bị khác', 'emailA', 'secondA'),
      write('Mật khẩu hiện tại sai bị từ chối', 'PUT', 'me/password', 422,
        { currentPassword: 'wrong-password', newPassword: '{{newPassword}}' }, 'memberA'),
      write('A xác nhận mật khẩu mới', 'PUT', 'me/password', 204,
        { currentPassword: '{{password}}', newPassword: '{{newPassword}}' }, 'memberA'),
      read('Phiên hiện tại vẫn đọc được hồ sơ', 'me/profile', 200, 'memberA', bodyCheck(same('body.accountId', 'memberAAccount'))),
      read('Phiên thiết bị khác mất quyền', 'me/profile', 401, 'secondA'),
      login('A đăng nhập được bằng mật khẩu mới', 'emailA', 'newA', 'newPassword'),
    ],
  },
};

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

export const admin = {
  'Quản trị viên có quyền tra cứu thấy đúng tài khoản A': [
    write('Tài khoản quản trị thử nhận vai trò admin', 'POST', sessions, 200, credentials('emailAdmin'), undefined,
      bodyCheck(eq('body.role', 'admin'), save('admin', 'body.accessToken'))),
    read('Admin có quyền tìm đúng tài khoản theo email', 'admin/accounts?q={{emailAQuery}}', 200, 'admin',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].accountId', 'memberAAccount'))),
    read('Thành viên không có quyền tra cứu quản trị', 'admin/accounts?q={{emailAQuery}}', 403, 'memberB', problem('FORBIDDEN')),
  ],
};
