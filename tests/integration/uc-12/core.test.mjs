import { problem, read } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { page, dates, search } from '../shared/discovery-requests.mjs';

export const setup = () => member('emailB', 'memberB');

const campus = 'posts?type=found&areaId=campus-{{run}}&q=campus-{{run}}&from=2026-12-01T00:00:00%2B07:00&to=2026-12-02T00:00:00%2B07:00';

export const cases = {
  'Tìm theo từ khóa và khoảng ngày rồi chuyển trang': [
    read('Thành viên dùng từ khóa viết hoa và ngày nhặt', search, 200, 'memberB', page(['new'], 'cursorSearch')),
    read('Khách thấy cùng kết quả trên trang đầu', search, 200, undefined, page(['new'])),
    read('Giữ đủ bộ lọc khi tải trang tiếp theo', search + '&cursor={{cursorSearch}}',
      200, 'memberB', page(['old'], null)),
    read('Đổi từ khóa hủy hiệu lực cursor', search.replace('{{keywordUpper}}', 'another-{{run}}') + '&cursor={{cursorSearch}}',
      400, undefined, problem('INVALID_REQUEST')),
    read('Không có kết quả khớp', 'posts?type=found&q=missing-{{run}}', 200, undefined, page([], null)),
    read('Từ chối khoảng ngày đảo ngược', 'posts?type=found&from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z',
      400, undefined, problem('INVALID_REQUEST')),
  ],
  'Kết hợp từ khóa, ngày và vòng tròn theo tiểu khu công khai': [
    read('Vòng tròn chứa điểm đại diện, khớp cả từ khóa và ngày',
      'posts?type=found&q=geo-{{run}}&searchLat=21.0383464&searchLng=105.7833447&searchRadiusM=50' + dates,
      200, undefined, page(['geo'], null)),
    read('Vòng tròn khác không chứa điểm đại diện',
      'posts?type=found&q=geo-{{run}}&searchLat=21.0399434&searchLng=105.7821918&searchRadiusM=50',
      200, 'memberB', page([], null)),
    read('Từ chối bộ lọc vùng thiếu bán kính',
      'posts?type=found&searchLat=21.0383464&searchLng=105.7833447', 400, undefined, problem('INVALID_REQUEST')),
  ],
  'Ngày lịch campus dùng biên đầu bao gồm và biên cuối loại trừ': [
    read('Khách thấy đúng những bài trong ngày campus', campus, 200, undefined, page(['campus-start', 'campus-last'], null)),
    read('Trang đầu của thành viên áp dụng đúng biên thời gian', campus + '&limit=1', 200, 'memberB',
      page(['campus-start'], 'campusCursor')),
    read('Cursor giữ đúng khoảng ngày và từ khóa', campus + '&limit=1&cursor={{campusCursor}}', 200, undefined,
      page(['campus-last'], null)),
    ...[['areaId=campus-{{run}}', 'areaId=feed-{{run}}'], ['type=found', 'type=lost'],
      ['to=2026-12-02', 'to=2026-12-03']].map(([from, to]) =>
      read('Đổi điều kiện tìm làm cursor cũ không hợp lệ', campus.replace(from, to) + '&limit=1&cursor={{campusCursor}}',
        400, 'memberB', problem('INVALID_REQUEST'))),
    read('Mở đúng bài tìm được', 'posts/{{run}}-campus-last', 200, 'memberB'),
  ],
};

export { seedFeed as seed } from '../shared/discovery-requests.mjs';
