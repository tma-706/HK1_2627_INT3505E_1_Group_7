import { check, eq, problem, read, request, save } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, projection, publicPhotoStatus, publishFound } from '../shared/publication-requests.mjs';

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  ...publishFound(descriptor),
];

export const cases = {
    'Khách và thành viên xem cùng bản chi tiết công khai': [
      read('Khách mở đúng bài vừa đăng', found, 200, undefined,
        check(projection, eq('body.photos.length', 1), save('publicPhoto', 'body.photos[0].url'))),
      read('Thành viên mở cùng chi tiết', found, 200, 'memberB', projection),
      structuredClone(publicPhotoStatus),
      request('ID ảnh lạ không đọc được qua bài công khai', 'GET', found + '/photos/{{missingId}}', 404,
        { token: 'memberB', test: problem('RESOURCE_NOT_FOUND') }),
      read('Khách không tải câu hỏi nhận đồ từ chi tiết', found + '/claim-questions', 401),
      read('Tác giả không mở câu hỏi để gửi claim chính mình', found + '/claim-questions', 404, 'memberA'),
      read('Thành viên khác mở được bộ câu hỏi qua API riêng', found + '/claim-questions', 200, 'memberB'),
      read('Bài ẩn không trả dữ liệu chi tiết', 'posts/{{hiddenPost}}', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
      read('Bài không tồn tại không trả dữ liệu chi tiết', 'posts/{{missingId}}', 404, undefined, problem('RESOURCE_NOT_FOUND')),
    ],
};

export { seedFeed as seed } from '../shared/discovery-requests.mjs';
