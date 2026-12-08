import { check, emailLink, parallel, parallelCheck, problem, read, request, save, write } from '../postman.mjs';
import { current, reset, sessions, credentials, receipt, resend, login, member } from '../shared/identity-requests.mjs';

export const cases = {
  'Dùng liên kết đặt lại một lần và đăng nhập bằng mật khẩu mới': [
    ...member('emailReset', 'resetSession'),
    write('Yêu cầu đặt lại mật khẩu', 'POST', 'password-reset-requests', 202, { email: '{{emailReset}}' },
      undefined, check(receipt, save('resetReceipt', 'body.requestId'))),
    read('Biên nhận không chứa mật khẩu', 'email-request-status/{{resetReceipt}}', 200, undefined, receipt),
    write('Biên nhận không phải token đặt lại', 'POST', 'password-resets', 400,
      { token: '{{resetReceipt}}', newPassword: '{{newPassword}}' }, undefined, problem('INVALID_REQUEST')),
    write('Token xác thực email không đặt lại được mật khẩu', 'POST', 'password-resets', 400,
      { token: '{{emailResetLink}}', newPassword: '{{newPassword}}' }, undefined, problem('INVALID_REQUEST')),
    request('Nhận liên kết đặt lại từ Worker', 'GET', 'email-request-status/{{resetReceipt}}', 200, {
      before: emailLink('emailReset', reset, 'resetLink', '30 phút'), test: receipt,
    }),
    request('Chỉ một lần dùng liên kết đặt lại đồng thời có hiệu lực', 'GET', 'posts?type=found&limit=1', 200, {
      before: parallel(Array.from({ length: 2 }, () => ({
        path: 'password-resets', method: 'POST', body: { token: '{{resetLink}}', newPassword: '{{newPassword}}' },
      }))),
      test: parallelCheck([204, 410], 'pm.expect(replies.find(reply => reply.status === 410).data.code).to.eql("LINK_NO_LONGER_VALID");'),
    }),
    read('Phiên cấp trước khi đổi mật khẩu bị thu hồi', current, 401, 'resetSession'),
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
};

export { seedIdentity as seed } from '../fixtures.mjs';
