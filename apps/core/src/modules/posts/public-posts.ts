import type { Pool, PoolClient } from 'pg';
import { sampleCampusGeo, validateSearchCircle } from '@lost-found/post-rules/geo';
import { cursorCodec, page } from '../pagination.js';
import { OperationError } from '../operation-error.js';
import { avatarUrl } from '../profile/avatar-url.js';
import { isDismissed } from './dismissed-found-posts.js';
import { readPublicPhotos, type postPhoto } from './post-photos.js';
import { matchingPublicSearchAreas, searchGeometryVersion } from './public-search-areas.js';
import { publicSharePath } from './public-share.js';

export interface FeedQuery {
  q?: string;
  type?: 'lost' | 'found';
  categoryId?: string;
  areaId?: string;
  searchLat?: number;
  searchLng?: number;
  searchRadiusM?: number;
  from?: string;
  to?: string;
  sort?: 'newest';
  cursor?: string;
  limit: number;
}

interface FeedRow {
  postId: string;
  type: 'found';
  title: string;
  description: string;
  categoryId: string;
  areaId: string;
  publicLocationLabel: string | null;
  occurredAt: Date;
  publishedAt: Date;
  status: 'open';
  visibility: 'visible';
  author: { displayName: string };
  avatarPublicId: string | null;
  custody: string | null;
}

const publicColumns = `post_id AS "postId", type, title, description, category_id AS "categoryId",
  area_id AS "areaId", public_location_label AS "publicLocationLabel", occurred_at AS "occurredAt", published_at AS "publishedAt",
  status, visibility, json_build_object('displayName', COALESCE(author.display_name, author_display_name)) AS author,
  author.avatar_public_id AS "avatarPublicId", custody`;
const publicCondition = "type = 'found' AND status = 'open' AND visibility = 'visible'";

function publicPost({ custody, avatarPublicId, publicLocationLabel, ...post }: FeedRow, origin: string, photos: ReturnType<typeof postPhoto>[] = []) {
  return { ...post, shareUrl: origin + publicSharePath(post.postId), ...(publicLocationLabel && { publicLocationLabel }), ...(custody ? { custody } : {}), photos,
    author: { ...post.author, ...(avatarPublicId ? { avatarUrl: avatarUrl(origin, avatarPublicId) } : {}) } };
}

export function prepareFeedQuery(query: FeedQuery) {
  const { from, to, type, searchLat, searchLng, searchRadiusM } = query;
  let circle;
  if (searchLat !== undefined || searchLng !== undefined || searchRadiusM !== undefined) {
    if (type !== 'found' || searchLat === undefined || searchLng === undefined || searchRadiusM === undefined) {
      throw new OperationError(400);
    }
    circle = validateSearchCircle({ latitude: searchLat, longitude: searchLng }, searchRadiusM, sampleCampusGeo);
    if (!circle) throw new OperationError(400);
  }

  const fromDate = from ? new Date(from) : undefined;
  const toDate = to ? new Date(to) : undefined;
  if ((fromDate && !Number.isFinite(+fromDate)) ||
      (toDate && !Number.isFinite(+toDate)) ||
      (fromDate && toDate && fromDate >= toDate)) throw new OperationError(400);

  return { ...query, fromDate, toDate,
    matchingAreas: circle ? matchingPublicSearchAreas(circle) : null,
    geometryScope: circle ? [circle.center.latitude, circle.center.longitude, circle.radiusM, searchGeometryVersion] : [],
  };
}

export async function readPublicPost(db: Pool, postId: string, origin: string) {
  const { rows } = await db.query<FeedRow>(`
    SELECT ${publicColumns} FROM public.posts
    LEFT JOIN public.public_profile_authors author ON author.account_id = posts.author_account_id
    WHERE ${publicCondition} AND post_id = $1`, [postId]);
  if (!rows[0]) return;
  const photos = await readPublicPhotos(db, [rows[0].postId], origin);
  return publicPost(rows[0], origin, photos.get(rows[0].postId));
}

export async function readPublicFeed(reader: Pool | PoolClient, query: ReturnType<typeof prepareFeedQuery>,
  cursorSecret: string, origin: string, accountId?: string) {
  const { limit, q, type, categoryId, areaId, fromDate, toDate, cursor, geometryScope, matchingAreas } = query;
  const codec = cursorCodec(cursorSecret,
    [accountId ?? 'guest', q, type, categoryId, areaId, fromDate, toDate, 'newest', limit, ...geometryScope]);
  const after = cursor ? codec.decode(cursor) : undefined;
  if (cursor && !after) throw new OperationError(400);

  const { rows } = await reader.query<FeedRow>(`
    SELECT ${publicColumns}
    FROM public.posts
    LEFT JOIN public.public_profile_authors author ON author.account_id = posts.author_account_id
    WHERE ${publicCondition}
      ${accountId ? `AND NOT ${isDismissed('posts.post_id')}` : ''}
      AND ($1::text IS NULL OR strpos(lower(title || ' ' || description), lower($1)) > 0)
      AND ($2::text IS NULL OR type = $2)
      AND ($3::text IS NULL OR category_id = $3)
      AND ($4::text IS NULL OR area_id = $4)
      AND ($5::timestamptz IS NULL OR occurred_at >= $5)
      AND ($6::timestamptz IS NULL OR occurred_at < $6)
      AND ($7::timestamptz IS NULL OR (published_at, post_id) < ($7, $8::text))
      AND ($10::text[] IS NULL OR EXISTS (
        SELECT 1 FROM public.published_post_search_areas AS search_area
        WHERE search_area.post_id = posts.post_id AND search_area.subarea_id = ANY($10)
      ))
    ORDER BY published_at DESC, post_id DESC
    LIMIT $9
  `, [q, type, categoryId, areaId, fromDate, toDate, after?.[0], after?.[1], limit + 1, matchingAreas]);

  const photos = await readPublicPhotos(reader, rows.slice(0, limit).map(post => post.postId), origin);
  return page(rows, limit, post => publicPost(post, origin, photos.get(post.postId)),
    post => codec.encode(post.publishedAt, post.postId));
}
