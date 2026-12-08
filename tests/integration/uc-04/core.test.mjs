import { bodyCheck, eq, problem, read, same, write } from '../postman.mjs';
import { login, member, avatar, securityMail } from '../shared/identity-requests.mjs';

export const setup = () => [...member('emailA', 'memberA'), ...member('emailB', 'memberB')];

export const cases = descriptor => ({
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
  'Đổi ảnh đại diện và đọc lại bản công khai': avatar(descriptor),
  'Khóa đổi mật khẩu không chặn cập nhật hồ sơ': [
    ...Array.from({ length: 5 }, (_, index) => write('B xác minh sai mật khẩu hiện tại', 'PUT', 'me/password',
      index === 4 ? 429 : 422, { currentPassword: 'wrong-password', newPassword: '{{newPassword}}' }, 'memberB',
      index === 4 ? bodyCheck(eq('body.code', 'PASSWORD_CHANGE_TEMPORARILY_LOCKED'),
        eq('pm.response.headers.get("Retry-After")', '900')) : undefined)),
    write('Mật khẩu đúng vẫn bị khóa trước hạn', 'PUT', 'me/password', 429,
      { currentPassword: '{{password}}', newPassword: '{{newPassword}}' }, 'memberB', problem('PASSWORD_CHANGE_TEMPORARILY_LOCKED')),
    write('B vẫn được phép sửa tên hồ sơ', 'PATCH', 'me/profile', 200, { displayName: 'Tên còn được sửa' }, 'memberB',
      bodyCheck(eq('body.displayName', 'Tên còn được sửa'))),
  ],
  ...securityMail,
});
