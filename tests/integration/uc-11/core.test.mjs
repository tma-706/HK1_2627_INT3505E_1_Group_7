import { problem, read } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { page, feedQuery } from '../shared/discovery-requests.mjs';

export const setup = () => member('emailB', 'memberB');

export const cases = {
  'Bảng tin khách và thành viên chỉ có bài Found công khai, theo trang': [
    read('Khách xem trang đầu, bài mới nhất trước', feedQuery, 200, undefined, page(['new'], 'cursorFeed')),
    read('Thành viên xem cùng trang đầu', feedQuery, 200, 'memberB', page(['new'])),
    read('Trang kế tiếp vẫn loại Lost và trạng thái không công khai', feedQuery + '&cursor={{cursorFeed}}',
      200, undefined, page(['old'], null)),
    read('Đổi khu vực hủy hiệu lực cursor', 'posts?type=found&areaId={{emptyArea}}&limit=1&cursor={{cursorFeed}}',
      400, undefined, problem('INVALID_REQUEST')),
    read('Khu vực trống trả đúng trang rỗng', 'posts?type=found&areaId={{emptyArea}}', 200, undefined, page([], null)),
  ],
  'Trùng thời điểm xuất bản vẫn có thứ tự ổn định qua hai trang': [
    read('Trang đầu dùng ID làm khóa phụ', 'posts?type=found&areaId=tie-{{run}}&limit=1', 200, undefined, page(['tie-b'], 'tieCursor')),
    read('Trang sau không lặp hoặc mất bài cùng mốc', 'posts?type=found&areaId=tie-{{run}}&limit=1&cursor={{tieCursor}}',
      200, 'memberB', page(['tie-a'], null)),
    read('Bài ẩn có thể xuất hiện trong dữ liệu nguồn nhưng không mở công khai', 'posts/{{hiddenPost}}', 404,
      'memberB', problem('RESOURCE_NOT_FOUND')),
  ],
};

export { seedFeed as seed } from '../shared/discovery-requests.mjs';
