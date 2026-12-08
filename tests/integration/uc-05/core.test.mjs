import { bodyCheck, eq, parallel, parallelCheck, problem, read, request, same, save, write } from '../postman.mjs';
import { image, media } from '../media.mjs';
import { member } from '../shared/identity-requests.mjs';
import { circle, lostDraft, lost, empty } from '../shared/publication-requests.mjs';

export const setup = () => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
];

const photoDraft = 'post-drafts/{{lostPhotoDraft}}';
export const cases = descriptor => ({
    'Lưu nháp, chọn vùng và xác nhận bài báo mất riêng tư': [
      write('A lưu nháp báo mất với tiêu đề và mô tả một ký tự', 'POST', 'post-drafts', 201,
        { type: 'lost', title: 'V', description: 'X', occurredAt: '{{occurredAt}}' }, 'memberA',
        bodyCheck(eq('[body.title, body.description, body.location]', ['V', 'X', null]), save('lostDraft', 'body.draftId'))),
      write('Thiếu vùng chặn xác nhận', 'POST', lostDraft + '/publications', 422, {}, 'memberA'),
      write('A chọn vùng mất và bổ sung tiêu đề', 'PATCH', lostDraft, 200, { location: circle, title: 'Bài báo mất {{run}}' },
        'memberA', bodyCheck(eq('body.location', circle))),
      read('A đọc bản xem trước riêng tư', lostDraft, 200, 'memberA', bodyCheck(eq('body.location', circle))),
      request('Hai xác nhận đồng thời chỉ tạo một bài Lost', 'GET', 'me/posts', 200, {
        token: 'memberA', before: parallel(Array.from({ length: 2 }, () => ({
          path: lostDraft + '/publications', method: 'POST', body: {}, token: 'memberA',
        }))),
        test: bodyCheck(parallelCheck([201, 409], 'const published = replies.find(reply => reply.status === 201).data;',
          eq('published.type', 'lost'), save('lostPost', 'published.postId')),
          'pm.expect(body.items.map(item => item.postId)).to.eql([published.postId]);'),
      }),
      read('A mở đúng bài vừa lưu trong Bài viết của tôi', lost, 200, 'memberA',
        bodyCheck(same('body.postId', 'lostPost'), eq('body.status', 'open'))),
    ],
    'Xác nhận lặp và bảo vệ bài Lost': [
      write('Không tạo bài thứ hai từ cùng nháp', 'POST', lostDraft + '/publications', 409, {}, 'memberA'),
      read('B không đọc được nháp của A', lostDraft, 404, 'memberB'),
      read('B không đọc được chi tiết chính chủ của A', lost, 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
      read('B không đọc được bài Lost qua đường công khai', 'posts/{{lostPost}}', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
      read('Tìm công khai không trả bài báo mất', 'posts?type=lost&q={{run}}', 200, 'memberB', empty),
    ],
    'Ảnh Lost được xử lý và chỉ mở qua bài chính chủ': [
      write('Tạo nháp Lost với khu vực thất lạc', 'POST', 'post-drafts', 201,
        { type: 'lost', title: 'Ví có ảnh riêng', description: 'Mô tả tích hợp', occurredAt: '{{occurredAt}}', location: circle },
        'memberA', bodyCheck(eq('body.categoryId', 'uncategorized'), eq('body.verificationQuestions', []),
          save('lostPhotoDraft', 'body.draftId'))),
      write('Nháp Lost không cho gắn câu hỏi xác minh', 'PUT', photoDraft + '/verification-questions', 404,
        { questions: ['Thử?'] }, 'memberA'),
      ...media('lostPhoto', photoDraft + '/uploads', descriptor),
      write('Gắn ảnh đã xử lý vào nháp Lost', 'PATCH', photoDraft, 200, { photoUploadIds: ['{{lostPhotoUpload}}'] }, 'memberA'),
      write('Xuất bản Lost có ảnh riêng', 'POST', photoDraft + '/publications', 201, {}, 'memberA',
        bodyCheck(eq('body.type', 'lost'), save('lostWithPhoto', 'body.postId'))),
      read('Đọc ảnh theo bài chính chủ', 'me/posts/{{lostWithPhoto}}', 200, 'memberA',
        bodyCheck(eq('body.photos.length', 1), same('body.photos[0].imageId', 'lostPhotoUpload'),
          save('ownerImage', 'body.photos[0].url'))),
      image('Tải ảnh WebP đã xử lý bằng URL chính chủ', '{{ownerImage}}'),
      read('Người khác không lấy được chi tiết chứa URL ảnh', 'me/posts/{{lostWithPhoto}}', 404, 'memberB'),
      read('Ảnh Lost không có đường truy cập công khai', 'posts/{{lostWithPhoto}}/photos/{{lostPhotoUpload}}', 404),
    ],
});
