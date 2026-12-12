import { invalidPathParameter } from '../http.js';
import { publicSharePath } from './public-share.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { sampleCampusGeo, searchRadius, validateSearchCircle } from '@lost-found/post-rules/geo';
import { matchingPublicSearchAreas, searchGeometryVersion } from './public-search-areas.js';
import { avatarUrl } from '../profile/avatar-url.js';
import { readPublicPhotos, type postPhoto } from './post-photos.js';

interface FeedQuery {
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

const nonempty = { type: 'string', minLength: 1 };
const dateTime = { type: 'string', format: 'date-time' };
const publicColumns = `post_id AS "postId", type, title, description, category_id AS "categoryId",
  area_id AS "areaId", public_location_label AS "publicLocationLabel", occurred_at AS "occurredAt", published_at AS "publishedAt",
  status, visibility, json_build_object('displayName', COALESCE(author.display_name, author_display_name)) AS author,
  author.avatar_public_id AS "avatarPublicId", custody`;
export const publicCondition = "type = 'found' AND status = 'open' AND visibility = 'visible'";

function publicPost({ custody, avatarPublicId, publicLocationLabel, ...post }: FeedRow, origin: string, photos: ReturnType<typeof postPhoto>[] = []) {
  return { ...post, shareUrl: origin + publicSharePath(post.postId), ...(publicLocationLabel && { publicLocationLabel }), ...(custody ? { custody } : {}), photos,
    author: { ...post.author, ...(avatarPublicId ? { avatarUrl: avatarUrl(origin, avatarPublicId) } : {}) } };
}

function problem(reply: FastifyReply, status: 400 | 404 | 503) {
  const [slug, code, title] = status === 400
    ? ['invalid-request', 'INVALID_REQUEST', 'Tham số hoặc dữ liệu gửi lên không hợp lệ.']
    : status === 404
      ? ['resource-not-found', 'RESOURCE_NOT_FOUND', 'Tài nguyên không tồn tại hoặc nằm ngoài phạm vi người gọi được xem.']
      : ['service-unavailable', 'SERVICE_UNAVAILABLE', 'Dịch vụ hoặc phụ thuộc tạm thời không khả dụng.'];
  return reply.code(status).type('application/problem+json').send({
    type: 'urn:campus-lost-found:problem:' + slug, title, status, code,
  });
}

export function registerPosts(app: FastifyInstance, db: Pool, cursorSecret: string, origin: string) {
  app.get<{ Params: { postId: string } }>('/api/v1/posts/:postId', {
    attachValidation: true,
    schema: { params: { type: 'object', required: ['postId'], properties: { postId: nonempty } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.validationError || invalidPathParameter(request.params)) return problem(reply, 400);
    try {
      const { rows } = await db.query<FeedRow>(`
        SELECT ${publicColumns} FROM public.posts
        LEFT JOIN public.public_profile_authors author ON author.account_id = posts.author_account_id
        WHERE ${publicCondition} AND post_id = $1`, [request.params.postId]);
      if (!rows[0]) return problem(reply, 404);
      const photos = await readPublicPhotos(db, [rows[0].postId], origin);
      return publicPost(rows[0], origin, photos.get(rows[0].postId));
    } catch {
      request.log.error('Public detail database query failed');
      return problem(reply, 503);
    }
  });

  app.get<{ Querystring: FeedQuery }>('/api/v1/posts', {
    attachValidation: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          q: nonempty, categoryId: nonempty, areaId: nonempty,
          type: { type: 'string', enum: ['lost', 'found'] },
          from: dateTime, to: dateTime,
          searchLat: { type: 'number', minimum: -90, maximum: 90 },
          searchLng: { type: 'number', minimum: -180, maximum: 180 },
          searchRadiusM: { type: 'integer', minimum: searchRadius.min, maximum: searchRadius.max },
          sort: { type: 'string', enum: ['newest'] },
          limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          cursor: { ...nonempty, maxLength: 2048 },
        },
      },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.validationError) return problem(reply, 400);

    const { limit, q, type, categoryId, areaId, from, to, cursor } = request.query;
    const { searchLat, searchLng, searchRadiusM } = request.query;
    let circle;
    if (searchLat !== undefined || searchLng !== undefined || searchRadiusM !== undefined) {
      if (type !== 'found' || searchLat === undefined || searchLng === undefined || searchRadiusM === undefined) return problem(reply, 400);
      circle = validateSearchCircle({ latitude: searchLat, longitude: searchLng }, searchRadiusM, sampleCampusGeo);
      if (!circle) return problem(reply, 400);
    }
    const matchingAreas = circle ? matchingPublicSearchAreas(circle) : null;
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    if ((fromDate && !Number.isFinite(+fromDate)) ||
        (toDate && !Number.isFinite(+toDate)) ||
        (fromDate && toDate && fromDate >= toDate)) {
      return problem(reply, 400);
    }

    // The first slice serves only public data. Every caller uses the same guest scope.
    const scope = JSON.stringify(['guest', q, type, categoryId, areaId, fromDate, toDate, 'newest', limit,
      ...(circle ? [circle.center.latitude, circle.center.longitude, circle.radiusM, searchGeometryVersion] : [])]);
    const sign = (payload: string) => createHmac('sha256', cursorSecret).update(scope + '.' + payload).digest();
    let after: [string, string] | undefined;
    if (cursor) {
      const [payload, signature, extra] = cursor.split('.');
      if (!payload || !signature || extra !== undefined) return problem(reply, 400);
      const expected = sign(payload);
      const provided = Buffer.from(signature, 'base64url');
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected) ||
          provided.toString('base64url') !== signature) return problem(reply, 400);
      after = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as [string, string];
    }

    try {
      const { rows } = await db.query<FeedRow>(`
        SELECT ${publicColumns}
        FROM public.posts
        LEFT JOIN public.public_profile_authors author ON author.account_id = posts.author_account_id
        WHERE ${publicCondition}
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

      const page = rows.slice(0, limit);
      let nextCursor = null;
      if (rows.length > limit) {
        const last = page[page.length - 1];
        const payload = Buffer.from(JSON.stringify([last.publishedAt, last.postId])).toString('base64url');
        nextCursor = payload + '.' + sign(payload).toString('base64url');
      }
      const photos = await readPublicPhotos(db, page.map(post => post.postId), origin);
      return { items: page.map(post => publicPost(post, origin, photos.get(post.postId))), nextCursor };
    } catch {
      request.log.error('Public feed database query failed');
      return problem(reply, 503);
    }
  });
}
