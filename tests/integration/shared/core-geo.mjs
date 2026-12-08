import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const project = process.env.COMPOSE_PROJECT_NAME ?? 'campus-geo';
const owner = randomUUID();
const other = randomUUID();
const found = owner + '-found';
const lost = owner + '-lost';
const legacy = owner + '-legacy';
const visible = owner + '-published';
const version = 'geo-v1-dev-1';

function sql(statement) {
  return execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: statement, encoding: 'utf8' }).trim();
}

assert.equal(sql("SELECT version FROM public.schema_migrations WHERE version = '008'"), '008');
try {
  sql(`
    BEGIN;
    INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash)
    VALUES ('${owner}', '${owner}@example.test', 'unused-fixture'),
           ('${other}', '${other}@example.test', 'unused-fixture');
    INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at, published_at,
      status, visibility, author_display_name, share_url, custody, author_account_id, private_note)
    VALUES
      ('${found}', 'found', 'Fixture Found', 'Synthetic post location fixture', 'keys', 'vnu-xuan-thuy',
       '2026-11-09', '2026-11-10', 'open', 'hidden', 'Fixture', 'https://example.test/', 'heldByFinder', '${owner}', 'Private'),
      ('${lost}', 'lost', 'Fixture Lost', 'Synthetic post location fixture', 'keys', 'vnu-xuan-thuy',
       '2026-11-09', '2026-11-10', 'returned', 'removed', 'Fixture', 'https://example.test/', NULL, '${owner}', NULL),
      ('${legacy}', 'lost', 'Fixture Legacy', 'Synthetic post location fixture', 'keys', 'unmapped',
       '2026-11-09', '2026-11-10', 'open', 'visible', 'Fixture', 'https://example.test/', NULL, '${owner}', NULL),
      ('${visible}', 'found', 'Fixture Public', 'Synthetic post location fixture', 'keys', 'vnu-xuan-thuy',
       '2026-11-09', '2026-11-10', 'open', 'visible', 'Fixture', 'https://example.test/', 'heldByFinder', '${owner}', NULL);
    INSERT INTO public.published_post_locations (post_id, post_type, latitude, longitude, radius_m, campus_version)
    VALUES ('${found}', 'found', 21.038, 105.780, NULL, '${version}'),
           ('${lost}', 'lost', 21.037, 105.782, 60, '${version}'),
           ('${visible}', 'found', 21.037, 105.782, NULL, '${version}');
    DO $$
    BEGIN
      BEGIN
        UPDATE public.published_post_locations SET radius_m = NULL WHERE post_id = '${lost}';
        RAISE EXCEPTION 'Lost storage accepted null radius';
      EXCEPTION WHEN check_violation THEN NULL;
      END;
      BEGIN
        UPDATE public.published_post_locations SET radius_m = 'NaN' WHERE post_id = '${lost}';
        RAISE EXCEPTION 'Lost storage accepted NaN radius';
      EXCEPTION WHEN check_violation THEN NULL;
      END;
      BEGIN
        UPDATE public.published_post_locations SET latitude = 'Infinity' WHERE post_id = '${found}';
        RAISE EXCEPTION 'Storage accepted infinite latitude';
      EXCEPTION WHEN check_violation THEN NULL;
      END;
      BEGIN
        UPDATE public.published_post_locations SET post_type = 'lost', radius_m = 60 WHERE post_id = '${found}';
        RAISE EXCEPTION 'Storage accepted different post type';
      EXCEPTION WHEN foreign_key_violation THEN NULL;
      END;
    END
    $$;
    COMMIT;
  `);
  execFileSync('docker', ['exec', '-i', project + '-core-1', 'node', '--input-type=module', '-'], { input: `
    import assert from 'node:assert/strict';
    import pg from 'pg';
    import { readPublishedPostLocation } from '../../dist/modules/posts/published-post-location.js';
    const { owner, other, found, lost, legacy, visible } = ${JSON.stringify({ owner, other, found, lost, legacy, visible })};
    const identity = new pg.Client({ user: 'core_identity', password: process.env.LF_IDENTITY_DB_PASSWORD });
    const reader = new pg.Client();
    await identity.connect();
    await reader.connect();
    try {
      const coordinates = { latitude: 21.037, longitude: 105.782 };
      assert.deepEqual(await readPublishedPostLocation(identity, owner, found), {
        location: { kind: 'point', point: { latitude: 21.038, longitude: 105.780 } },
      });
      assert.deepEqual(await readPublishedPostLocation(identity, owner, lost), { location: { kind: 'circle', center: coordinates, radiusM: 60 } });
      assert.deepEqual(await readPublishedPostLocation(identity, owner, legacy), { location: null });
      assert.equal(await readPublishedPostLocation(identity, other, found), undefined);
      assert.equal(await readPublishedPostLocation(identity, other, 'missing-' + found), undefined);
      assert.equal((await reader.query('SELECT post_id FROM public.posts WHERE post_id = $1', [visible])).rowCount, 1);
      assert.equal((await reader.query('SELECT post_id FROM public.posts WHERE post_id = ANY($1)', [[found, lost]])).rowCount, 0);
      await assert.rejects(reader.query('SELECT latitude FROM public.published_post_locations'), { code: '42501' });
      await assert.rejects(reader.query('SELECT private_note FROM public.posts'), { code: '42501' });
    } finally {
      await Promise.all([identity.end(), reader.end()]);
    }
  ` });

  const gateway = process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443';
  const request = path => fetch(gateway + '/api/v1/posts' + path, { signal: AbortSignal.timeout(5_000) });
  const detail = await request('/' + visible);
  assert.equal(detail.status, 200);
  const publicDetail = await detail.json();
  assert.equal(publicDetail.areaId, 'vnu-xuan-thuy');
  const feed = await request('?areaId=vnu-xuan-thuy');
  assert.equal(feed.status, 200);
  const publicPosts = (await feed.json()).items;
  assert.ok(publicPosts.some(post => post.postId === visible));
  assert.ok(!publicPosts.some(post => post.postId === found || post.postId === lost));
  assert.doesNotMatch(JSON.stringify([publicDetail, ...publicPosts]), /"(location|latitude|longitude|radiusM|privateNote)"/);
  assert.equal((await request('/' + found)).status, 404);
  console.log('Published location storage, owner lookup, feed role isolation and public DTOs verified.');
} finally {
  sql(`
    DELETE FROM public.posts WHERE post_id IN ('${found}', '${lost}', '${legacy}', '${visible}');
    DELETE FROM public.identity_accounts WHERE account_id IN ('${owner}', '${other}');
  `);
}
