import { check, get, parallel, parallelCheck, problem, read, request, same, write } from '../postman.mjs';
import { sessions, credentials, receipt, register, verify, resend, login } from '../shared/identity-requests.mjs';

export const cases = {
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
  'Hai yêu cầu đăng ký cùng một email chỉ kích hoạt một tài khoản': [
    request('Gửi đồng thời hai dạng email', 'GET', 'posts?type=found&limit=1', 200, {
      before: parallel(['emailB', 'emailBUpper'].map(email => ({
        path: 'accounts', method: 'POST', body: credentials(email),
      }))),
      test: parallelCheck([202, 202], 'replies.forEach(reply => pm.expect(reply.data.status).to.eql("received"));',
        'pm.expect(replies[0].data.requestId).not.to.eql(replies[1].data.requestId);'),
    }),
    verify('emailB'),
    login('Đăng nhập bằng email đã chuẩn hóa', 'emailBUpper', 'raceMember'),
  ],
};

export { seedIdentity as seed } from '../fixtures.mjs';
