import { bodyCheck, check, eq, get, problem, read, request, save, write } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, projection, publishFound } from '../shared/publication-requests.mjs';

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  ...publishFound(descriptor),
];

export const cases = {
    'Người nhận mở liên kết và chỉ tải chi tiết công khai': [
      read('Lấy liên kết chia sẻ từ bài công khai', found, 200, undefined, check(projection,
        'pm.expect(body.shareUrl).to.eql(' + get('gateway') + ' + "/share/posts/" + ' + get('foundPost') + ');',
        save('shareUrl', 'body.shareUrl'), save('sharePhoto', 'body.photos[0].url'))),
      request('Người nhận tải trang đích HTTPS', 'GET', '{{shareUrl}}', 200, { direct: true,
        test: check("pm.expect(pm.response.headers.get('Content-Type')).to.include('text/html');",
          eq("pm.response.headers.get('Cache-Control')", 'no-store'),
          "pm.expect(pm.response.text()).to.include('/share/assets/post.js');") }),
      read('API của trang đích chỉ cung cấp dữ liệu công khai', found, 200, undefined, projection),
      request('Trang đích của bài ẩn bắt đầu với khung trống', 'GET', '{{gateway}}/share/posts/{{hiddenPost}}', 200,
        { direct: true, test: "pm.expect(pm.response.text()).to.include('<article id=\"post\" aria-labelledby=\"title\" hidden>');" }),
      read('Trang đích không tải được dữ liệu của bài ẩn', 'posts/{{hiddenPost}}', 404, undefined, problem('RESOURCE_NOT_FOUND')),
    ],
    'Liên kết và ảnh cũ áp dụng lại trạng thái khi tác giả đóng và mở bài': [
      write('Tác giả đóng bài từng được chia sẻ', 'POST', found + '/closures', 200,
        { reason: 'noLongerNeeded' }, 'memberA', bodyCheck(eq('body.status', 'closed'))),
      ...[undefined, 'memberB'].map(token => read('Chi tiết qua liên kết cũ không còn công khai',
        found, 404, token, problem('RESOURCE_NOT_FOUND'))),
      request('URL ảnh cũ không trả ảnh của bài đã đóng', 'GET', '{{sharePhoto}}', 404, {
        direct: true, test: check(problem('RESOURCE_NOT_FOUND'), eq('pm.response.headers.get("Cache-Control")', 'no-store')),
      }),
      write('Tác giả mở lại bài', 'POST', found + '/reopenings', 200, undefined, 'memberA',
        bodyCheck(eq('body.status', 'open'))),
      read('Liên kết cũ hiển thị lại đúng bài khi đủ điều kiện', found, 200, 'memberB', projection),
    ],
};

export { seedFeed as seed } from '../shared/discovery-requests.mjs';
