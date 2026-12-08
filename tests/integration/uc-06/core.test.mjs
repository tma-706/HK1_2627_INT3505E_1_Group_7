import { bodyCheck, check, eq, get, read, request, save, write } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, foundDraft, projection, exactFound, publishFound } from '../shared/publication-requests.mjs';

export const setup = () => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
];

function readPhoto(name, test) {
  return request(name, 'GET', '{{publicPhoto}}', 200, {
    direct: true,
    test: check(eq('pm.response.headers.get("Content-Type")', 'image/webp'),
      eq('pm.response.headers.get("Cache-Control")', 'no-store'), test),
  });
}

export const cases = (descriptor, secondPhotoDescriptor) => ({
  'A đăng bài báo nhặt và B tìm thấy đúng bài vừa đăng': [
    ...publishFound(descriptor, { checkMissingPhoto: true, race: true, secondPhoto: secondPhotoDescriptor }),
    read('B tìm theo từ khóa và nhận đúng ID vừa xuất bản', 'posts?type=found&q={{searchWord}}', 200, 'memberB', exactFound),
    read('B mở đúng chi tiết từ kết quả', found, 200, 'memberB', projection),
  ],
  'Gửi lại xác nhận xuất bản không nhân đôi bài Found': [
    write('Nháp đã đăng trả xung đột', 'POST', foundDraft + '/publications', 409,
      { textReviewId: '{{review}}' }, 'memberA'),
    read('B tìm lại vẫn chỉ thấy một bài đúng ID', 'posts?type=found&q={{searchWord}}', 200, 'memberB', exactFound),
  ],
  'Người xem chỉ truy cập ảnh đã xử lý tự động': [
    read('Chi tiết chỉ tham chiếu ảnh dẫn xuất', found, 200, 'memberB', bodyCheck(eq('body.photos.length', 2),
      "pm.expect(body.photos[0].url).to.match(/\\/api\\/v1\\/posts\\/[^/]+\\/photos\\/[^/]+$/);")),
    read('Lấy URL ảnh dẫn xuất', found, 200, 'memberB', bodyCheck(save('publicPhoto', 'body.photos[0].url'))),
    readPhoto('Ảnh công khai đầu tiên là ảnh WebP', save('firstPhotoBytes', 'pm.response.stream.toString("base64")')),
    read('Ảnh công khai giữ đúng thứ tự đã chọn', found, 200, 'memberB',
      bodyCheck('pm.expect(body.photos.map(photo => photo.imageId)).to.eql([pm.variables.get("foundPhotoUpload"), pm.variables.get("secondPhotoUpload")]);',
        save('publicPhoto', 'body.photos[1].url'))),
    readPhoto('Ảnh công khai thứ hai có nội dung khác ảnh đầu',
      'pm.expect(pm.response.stream.toString("base64")).not.to.eql(' + get('firstPhotoBytes') + ');'),
    read('B không đọc được upload riêng', 'uploads/{{foundPhotoUpload}}', 404, 'memberB'),
  ],
});
