import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixturePasswordHash, sql } from '../fixtures.mjs';
import { bodyCheck, check, eq, parallel, parallelCheck, problem, read, request, same, write } from '../postman.mjs';
import { sessions, current, credentials, login, member } from '../shared/identity-requests.mjs';

export const cases = {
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
  'Cạnh tranh tại ngưỡng khóa và đăng nhập sau khi hết khóa': [
    ...member('emailC', 'raceC'),
    request('Năm lần sai đồng thời dùng chung bộ đếm', 'GET', current, 200, {
      token: 'raceC',
      before: parallel(Array.from({ length: 5 }, (_, i) => ({
        path: sessions, method: 'POST', body: { ...credentials(i % 2 ? 'emailCUpper' : 'emailC'), password: 'wrong-password' },
      }))),
      test: parallelCheck([401, 401, 401, 401, 429],
        'pm.expect(replies.find(reply => reply.status === 429).retry).to.eql("900");'),
    }),
    write('Mật khẩu đúng vẫn bị khóa trước hạn', 'POST', sessions, 429, credentials('emailC'), undefined, problem('LOGIN_TEMPORARILY_LOCKED')),
    login('Tài khoản đủ điều kiện đăng nhập sau hạn khóa', 'agedEmail', 'agedSession'),
  ],
};

export function seed(run, password) {
  const agedEmail = run + '-aged@example.test';
  const hash = fixturePasswordHash(password);
  sql(`BEGIN;
    INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at)
      VALUES ('${randomUUID()}', '${agedEmail}', '${hash}', now());
    INSERT INTO public.identity_login_windows (email_normalized, locked_until, discard_after)
      VALUES ('${agedEmail}', now() - interval '1 minute', now() - interval '1 minute');
    COMMIT;`);
  return { agedEmail };
}
