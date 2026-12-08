import { bodyCheck, eq, get, save } from '../postman.mjs';
import { sql } from '../fixtures.mjs';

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
  ['tie-a', 'found', 'open', 'visible', 4],
  ['tie-b', 'found', 'open', 'visible', 4],
  ['campus-start', 'found', 'open', 'visible', 2, '2026-11-30T17:00:00Z'],
  ['campus-last', 'found', 'open', 'visible', 1, '2026-12-01T16:59:59.999Z'],
  ['campus-before', 'found', 'open', 'visible', 3, '2026-11-30T16:59:59.999Z'],
  ['campus-after', 'found', 'open', 'visible', 3, '2026-12-01T17:00:00Z'],
];

export function seedFeed(run) {
  // The public routes have no write operation for these test states. Seed synthetic rows only.
  const rows = fixtures.map(([suffix, type, status, visibility, hour, date]) => {
    const area = suffix.startsWith('tie-') ? 'tie' : suffix.startsWith('campus-') ? 'campus' :
      suffix === 'later' || suffix === 'geo' ? 'extra' : 'feed';
    const keyword = ['campus', 'tie'].includes(area) ? area : suffix === 'geo' ? 'geo' : 'keyword';
    const day = suffix === 'later' ? 2 : 1;
    return "('" + run + '-' + suffix + "', '" + type + "', '" + keyword + '-' + run +
      "', 'Synthetic public description.', 'keys', '" + area + '-' + run + "', '" + (date ?? '2026-12-0' + day + 'T00:00:00Z') +
      "', '2026-12-03T0" + hour + ":00:00Z', '" + status + "', '" + visibility +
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

export function page(items, cursor) {
  return bodyCheck(
    'pm.expect(body.items.map(post => post.postId)).to.eql(' + JSON.stringify(items) + '.map(suffix => ' + get('run') + ' + "-" + suffix));',
    'pm.expect(body.items.every(post => post.type === "found" && post.status === "open" && post.visibility === "visible")).to.eql(true);',
    cursor === null ? eq('body.nextCursor', null) : cursor ?
      'pm.expect(body.nextCursor).to.be.a("string").and.not.be.empty; ' + save(cursor, 'body.nextCursor') : '',
  );
}

export const feedQuery = 'posts?type=found&areaId={{feedArea}}&limit=1';
export const dates = '&from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z';
export const search = 'posts?type=found&q={{keywordUpper}}' + dates + '&limit=1';
