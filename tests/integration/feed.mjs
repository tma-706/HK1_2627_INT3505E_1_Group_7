import { sql } from './fixtures.mjs';
import { bodyCheck, eq, get, problem, read, save } from './postman.mjs';

const fixtures = [
  ['old', 'found', 'open', 'visible', 1],
  ['new', 'found', 'open', 'visible', 2],
  ['lost', 'lost', 'open', 'visible', 3],
  ['pending', 'found', 'pendingReturnConfirmation', 'visible', 3],
  ['closed', 'found', 'closed', 'visible', 3],
  ['returned', 'found', 'returned', 'visible', 3],
  ['hidden', 'found', 'open', 'hidden', 3],
  ['removed', 'found', 'open', 'removed', 3],
  ['geo', 'found', 'open', 'visible', 3],
  ['later', 'found', 'open', 'visible', 3],
];

export function seedFeed(run) {
  // The public routes have no write operation for these test states. Seed synthetic rows only.
  const rows = fixtures.map(([suffix, type, status, visibility, hour]) => {
    const area = suffix === 'later' || suffix === 'geo' ? 'extra' : 'feed';
    const keyword = suffix === 'geo' ? 'geo' : 'keyword';
    const day = suffix === 'later' ? 2 : 1;
    return "('" + run + '-' + suffix + "', '" + type + "', '" + keyword + '-' + run +
      "', 'Synthetic public description.', 'keys', '" + area + '-' + run + "', '2026-12-0" + day +
      "T00:00:00Z', '2026-12-03T0" + hour + ":00:00Z', '" + status + "', '" + visibility +
      "', 'Synthetic member', 'https://example.test/posts/" + suffix + "', " +
      (type === 'found' ? "'heldByFinder'" : 'NULL') + ')';
  });
  if (!/^uc-[a-f0-9]{24}$/.test(run)) throw new Error('Invalid test fixture name');
  const setup = [
    'BEGIN;',
    'INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at, published_at,',
    '  status, visibility, author_display_name, share_url, custody) VALUES ' + rows.join(',\n') + ';',
    "INSERT INTO public.published_post_search_areas VALUES ('" + run + "-geo', 'found', 'xuan-thuy-library');",
    'COMMIT;',
  ].join('\n');
  sql(setup);
}

function page(items, cursor) {
  return bodyCheck(
    'pm.expect(body.items.map(post => post.postId)).to.eql(' + JSON.stringify(items) + '.map(suffix => ' + get('run') + ' + "-" + suffix));',
    'pm.expect(body.items.every(post => post.type === "found" && post.status === "open" && post.visibility === "visible")).to.eql(true);',
    cursor === null ? eq('body.nextCursor', null) : cursor ?
      'pm.expect(body.nextCursor).to.be.a("string").and.not.be.empty; ' + save(cursor, 'body.nextCursor') : '',
  );
}

const feedQuery = 'posts?type=found&areaId={{feedArea}}&limit=1';
const dates = '&from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z';
const search = 'posts?type=found&q={{keywordUpper}}' + dates + '&limit=1';

export const feed = {
  UC11: {
    'Bảng tin khách và thành viên chỉ có bài Found công khai, theo trang': [
      read('Khách xem trang đầu, bài mới nhất trước', feedQuery, 200, undefined, page(['new'], 'cursorFeed')),
      read('Thành viên xem cùng trang đầu', feedQuery, 200, 'memberB', page(['new'])),
      read('Trang kế tiếp vẫn loại Lost và trạng thái không công khai', feedQuery + '&cursor={{cursorFeed}}',
        200, undefined, page(['old'], null)),
      read('Đổi khu vực hủy hiệu lực cursor', 'posts?type=found&areaId={{emptyArea}}&limit=1&cursor={{cursorFeed}}',
        400, undefined, problem('INVALID_REQUEST')),
      read('Khu vực trống trả đúng trang rỗng', 'posts?type=found&areaId={{emptyArea}}', 200, undefined, page([], null)),
    ],
  },
  UC12: {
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
  },
};
