import { randomUUID } from 'node:crypto';
import { fixturePasswordHash, sql } from '../fixtures.mjs';
import { bodyCheck, check, eq, get, problem, read, request } from '../postman.mjs';
import { login, member } from '../shared/identity-requests.mjs';
import { circle, lost, empty, publishFound, publishLost, submitClaim } from '../shared/publication-requests.mjs';

export function seed(run, password) {
  const bulkEmail = run + '-bulk@example.test';
  const owner = randomUUID();
  const hash = fixturePasswordHash(password);
  sql(`BEGIN;
    INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at)
      VALUES ('${owner}', '${bulkEmail}', '${hash}', now());
    INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at, published_at,
      status, visibility, author_display_name, author_account_id, share_url)
    SELECT '${run}-bulk-' || n, 'lost', 'Bài thử phân trang', 'Mô tả thử', 'keys', 'vnu-xuan-thuy',
      now(), now(), 'open', 'visible', 'Tác giả thử', '${owner}', '/posts/${run}-bulk-' || n
    FROM generate_series(1, 1001) AS n;
    COMMIT;`);
  return { bulkEmail };
}

const bulk = 'me/posts?type=lost&limit=50';
const readPages = check(
  'const seen = [];',
  'function page(cursor, left) {',
  '  const url = pm.variables.replaceIn("{{gateway}}/api/v1/' + bulk + '") +',
  '    (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");',
  '  pm.sendRequest({ url, header: { Authorization: "Bearer " + ' + get('bulkOwner') + ' } }, (error, response) => {',
  '    if (error || response.code !== 200) throw new Error("Cannot read owner page");',
  '    const body = response.json();',
  '    if (body.items.some(item => item.type !== "lost")) throw new Error("Unexpected post type");',
  '    seen.push(...body.items.map(item => item.postId));',
  '    if (!body.nextCursor) { pm.variables.set("bulkIds", JSON.stringify(seen)); return; }',
  '    if (!left) throw new Error("Owner pagination did not reach the last page");',
  '    page(body.nextCursor, left - 1);',
  '  });',
  '}',
  'page(null, 21);',
);

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  ...publishFound(descriptor),
  ...publishLost,
  ...submitClaim,
];

export const cases = {
    'Xem bài Lost và Found chính chủ, với trạng thái và lịch sử': [
      read('A thấy đúng hai bài vừa đăng trong danh sách', 'me/posts', 200, 'memberA', bodyCheck(
        'pm.expect(body.items.map(item => item.postId)).to.have.members([' + get('lostPost') + ',' + get('foundPost') + ']);',
        'const post = body.items.find(item => item.postId === ' + get('foundPost') + ');',
        eq('[post.status, post.visibility, post.newClaimCount, post.newResponseCount]', ['open', 'visible', 1, 0]))),
      read('A mở chi tiết Lost và đọc vùng riêng', lost + '/location', 200, 'memberA', bodyCheck(eq('body.location', circle))),
      read('A xem lịch sử claim vừa nhận', 'me/posts/{{foundPost}}/interaction-history', 200, 'memberA',
        bodyCheck('pm.expect(body.items.map(item => item.interactionId)).to.include(' + get('claim') + ');')),
      read('B thấy danh sách trống của chính mình', 'me/posts', 200, 'memberB', empty),
      read('B không thấy lịch sử bài của A', 'me/posts/{{foundPost}}/interaction-history', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
    ],
  'Duyệt đủ 1.001 bài chính chủ và kiểm phạm vi phân trang': [
    login('Tác giả của lô bài thử đăng nhập', 'bulkEmail', 'bulkOwner'),
    request('Đọc hết các trang mà không mất hoặc lặp ID', 'GET', bulk, 200, {
      token: 'bulkOwner', before: readPages,
      test: bodyCheck('const ids = JSON.parse(' + get('bulkIds') + ');',
        eq('body.items.length', 50), eq('ids.length', 1001), eq('new Set(ids).size', 1001),
        'pm.expect(ids.every(id => id.startsWith(' + get('run') + ' + "-bulk-"))).to.eql(true);'),
    }),
    read('Người khác không đọc được bài trong lô', 'me/posts/{{run}}-bulk-1', 404, 'memberB'),
    ...['limit=51', 'limit=0', 'type=invalid'].map(query =>
      read('Từ chối tham số không hợp lệ', 'me/posts?' + query, 400, 'bulkOwner')),
  ],
};
