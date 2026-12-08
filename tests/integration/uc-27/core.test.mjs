import { randomUUID } from 'node:crypto';
import { seedIdentity, sql } from '../fixtures.mjs';
import { bodyCheck, eq, problem, read, same, save, write } from '../postman.mjs';
import { sessions, credentials, member } from '../shared/identity-requests.mjs';

export const setup = () => [...member('emailA', 'memberA'), ...member('emailB', 'memberB')];

export const cases = {
  'Quản trị viên có quyền tra cứu thấy đúng tài khoản A': [
    write('Tài khoản quản trị thử nhận vai trò admin', 'POST', sessions, 200, credentials('emailAdmin'), undefined,
      bodyCheck(eq('body.role', 'admin'), save('admin', 'body.accessToken'))),
    read('Admin có quyền tìm đúng tài khoản theo email', 'admin/accounts?q={{emailAQuery}}', 200, 'admin',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].accountId', 'memberAAccount'))),
    write('Tài khoản Admin thiếu quyền vẫn nhận vai trò admin', 'POST', sessions, 200, credentials('emailAdminWithoutGrant'), undefined,
      bodyCheck(eq('body.role', 'admin'), save('restrictedAdmin', 'body.accessToken'))),
    read('Admin thiếu quyền nhận 403', 'admin/accounts?q={{emailAQuery}}', 403, 'restrictedAdmin', problem('FORBIDDEN')),
    read('Thành viên không có quyền tra cứu quản trị', 'admin/accounts?q={{emailAQuery}}', 403, 'memberB', problem('FORBIDDEN')),
  ],
  'Lọc theo trạng thái, phân trang và ràng buộc cursor': [
    read('Admin lọc tài khoản active và nhận cursor', 'admin/accounts?q={{run}}&status=active&limit=1', 200, 'admin',
      bodyCheck(eq('body.items.length', 1), eq('body.items[0].status', 'active'),
        save('accountPage1', 'body.items[0].accountId'), save('accountCursor', 'body.nextCursor'),
        'pm.expect(body.nextCursor).to.be.a("string").and.not.be.empty;')),
    read('Trang sau không lặp lại tài khoản', 'admin/accounts?q={{run}}&status=active&limit=1&cursor={{accountCursor}}', 200, 'admin',
      bodyCheck(eq('body.items.length', 1), eq('body.items[0].status', 'active'),
        "pm.expect(body.items[0].accountId).not.to.eql(pm.variables.get('accountPage1'));")),
    read('Đổi bộ lọc vô hiệu cursor', 'admin/accounts?q={{run}}&status=unverified&limit=1&cursor={{accountCursor}}', 400, 'admin'),
    ...[['unverified', 'expiredVerificationEmail'], ['temporarilyLoginLocked', 'lockedLookupEmail'],
      ['moderationLocked', 'moderatedLookupEmail']].map(([status, expected]) =>
      read('Lọc đúng trạng thái ' + status, 'admin/accounts?q={{run}}&status=' + status, 200, 'admin',
        bodyCheck(eq('body.items.length', 1), eq('body.items[0].status', status), same('body.items[0].email', expected)))),
    read('Trạng thái sai bị từ chối', 'admin/accounts?status=invalid', 400, 'admin'),
    read('Không có kết quả trả trang rỗng', 'admin/accounts?q=missing-{{run}}', 200, 'admin',
      bodyCheck(eq('body', { items: [], nextCursor: null }))),
  ],
  'Tìm theo tên hiển thị': [
    write('Lưu tên riêng cho tài khoản thử', 'PATCH', 'me/profile', 200, { displayName: 'Người thử {{searchWord}}' }, 'memberA'),
    read('Tìm theo tên trả đúng tài khoản', 'admin/accounts?q={{searchWord}}', 200, 'admin',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].accountId', 'memberAAccount'))),
  ],
};

export function seed(run, password) {
  const fixtures = seedIdentity(run, password);
  const lockedLookupEmail = fixtures.expiredResetEmail;
  const moderatedLookupEmail = run + '-moderated@example.test';
  sql(`INSERT INTO public.identity_login_windows (email_normalized, locked_until, discard_after)
    VALUES ('${lockedLookupEmail}', statement_timestamp() + interval '15 minutes', statement_timestamp() + interval '15 minutes');
    INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, moderation_until)
      VALUES ('${randomUUID()}', '${moderatedLookupEmail}', 'unused-fixture', now(), now() + interval '15 minutes');`);
  return { ...fixtures, lockedLookupEmail, moderatedLookupEmail };
}
