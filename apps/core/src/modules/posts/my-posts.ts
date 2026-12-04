import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import type { IdentityService } from '../identity/service.js';
import { api, bearer, problem, sessionProblem } from '../profile/http.js';
import { readOwnerPhotos, type PostStorage, type postPhoto } from './post-photos.js';
import { readPublishedPostLocation } from './published-post-location.js';

type PostType = 'lost' | 'found';
type Position = [string, string];
type Query = { limit?: unknown; cursor?: unknown; type?: unknown };
type PostRow = {
  postId: string;
  type: PostType;
  title: string;
  description: string;
  categoryId: string;
  areaId: string;
  publicLocationLabel: string | null;
  occurredAt: Date;
  occurredUntil: Date | null;
  publishedAt: Date;
  status: string;
  visibility: string;
  custody: string | null;
  privateNote?: string | null;
  pendingCount: number;
  acceptedInteractionId: string | null;
};
type HistoryRow = { eventId: string; interactionId: string; type: string; occurredAt: Date };

const postColumns = `p.post_id AS "postId", p.type, p.title, p.description, p.category_id AS "categoryId",
  p.area_id AS "areaId", p.public_location_label AS "publicLocationLabel", p.occurred_at AS "occurredAt", p.occurred_until AS "occurredUntil", p.published_at AS "publishedAt",
  p.status, p.visibility, p.custody`;
// Code shared by the count, accepted interaction and history projections.
const authorReadable = 'i.post_id = p.post_id AND i.author_readable';
const interactionColumns = `
  (SELECT count(*)::integer FROM public.post_interactions i
    WHERE ${authorReadable} AND i.status = 'pending') AS "pendingCount",
  (SELECT i.interaction_id FROM public.post_interactions i
    WHERE ${authorReadable} AND i.status IN ('approved', 'accepted')) AS "acceptedInteractionId"`;

function postDto({ custody, privateNote, occurredUntil, pendingCount, publicLocationLabel, ...post }: PostRow, photos: ReturnType<typeof postPhoto>[] = []) {
  return {
    ...post, photos,
    ...(publicLocationLabel && { publicLocationLabel }),
    ...(occurredUntil && { occurredUntil }),
    newClaimCount: post.type === 'found' ? pendingCount : 0,
    newResponseCount: post.type === 'lost' ? pendingCount : 0,
    ...(custody !== null ? { custody } : {}),
    ...(privateNote != null && post.type === 'found' ? { privateNote } : {}),
  };
}

function pagination(query: Query) {
  const limit = query.limit === undefined ? 20
    : typeof query.limit === 'string' && /^\d+$/.test(query.limit) ? Number(query.limit) : NaN;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return;
  if (query.cursor !== undefined && (typeof query.cursor !== 'string' || !query.cursor)) return;
  return { limit, cursor: query.cursor };
}

function cursorCodec(secret: string, scope: readonly unknown[]) {
  const prefix = JSON.stringify(['uc08-v1', ...scope]) + '.';
  const sign = (payload: string) => createHmac('sha256', secret).update(prefix + payload).digest();
  return {
    encode(at: Date, id: string) {
      const payload = Buffer.from(JSON.stringify([at.toISOString(), id])).toString('base64url');
      return payload + '.' + sign(payload).toString('base64url');
    },
    decode(cursor: string): Position | undefined {
      const [payload, signature, extra] = cursor.split('.');
      if (!payload || !signature || extra !== undefined) return;
      const provided = Buffer.from(signature, 'base64url');
      const expected = sign(payload);
      if (provided.length !== expected.length || provided.toString('base64url') !== signature ||
          !timingSafeEqual(provided, expected)) return;
      try {
        const decoded = Buffer.from(payload, 'base64url');
        if (decoded.toString('base64url') !== payload) return;
        const pair: unknown = JSON.parse(decoded.toString('utf8'));
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' ||
            typeof pair[1] !== 'string' || !pair[1]) return;
        const at = new Date(pair[0]);
        if (Number.isFinite(+at) && at.toISOString() === pair[0]) return [pair[0], pair[1]];
      } catch {
        return;
      }
    },
  };
}

function page<Row, Item>(rows: Row[], limit: number, dto: (row: Row) => Item, cursor: (row: Row) => string) {
  const items = rows.slice(0, limit);
  return { items: items.map(dto), nextCursor: rows.length > limit ? cursor(items[items.length - 1]) : null };
}

type Result = { status: 400 | 404 } | { value: unknown };

export async function registerMyPosts(app: FastifyInstance, identity: IdentityService, secret: string, origin: string, storage?: PostStorage) {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ route: request.routeOptions.url, status: reply.statusCode,
      elapsedMs: reply.elapsedTime }, 'My posts request completed');
  });

  async function read(request: FastifyRequest, reply: FastifyReply,
    operation: (client: PoolClient, accountId: string, expiresAt: Date) => Promise<Result>) {
    try {
      const result = await identity.withSession(bearer(request.headers.authorization), false,
        (client, account, session) => operation(client, account.account_id, session.expires_at));
      if (result.status !== 'allowed') return sessionProblem(reply, result.status);
      return 'status' in result.value ? problem(reply, result.value.status) : result.value.value;
    } catch {
      request.log.error('My posts database read did not complete');
      return problem(reply, 503);
    }
  }

  app.get<{ Querystring: Query }>(`${api}/me/posts`, (request, reply) => read(request, reply, async (client, id, expiresAt) => {
    const { type } = request.query;
    const params = pagination(request.query);
    if (!params || (type !== undefined && type !== 'lost' && type !== 'found')) return { status: 400 };

    const { limit, cursor } = params;
    const codec = cursorCodec(secret, ['listMyPosts', id, type ?? null, 'publishedAt:postId:desc', limit]);
    const after = cursor ? codec.decode(cursor) : undefined;
    if (cursor && !after) return { status: 400 };

    const { rows } = await client.query<PostRow>(`
      SELECT ${postColumns}, ${interactionColumns} FROM (
        SELECT post_id, type, title, description, category_id, area_id, public_location_label,
          occurred_at, occurred_until, published_at, status, visibility, custody
        FROM public.posts
        WHERE author_account_id = $1
          AND ($2::text IS NULL OR type = $2)
          AND ($3::timestamptz IS NULL OR (published_at, post_id) < ($3, $4::text))
        ORDER BY published_at DESC, post_id DESC LIMIT $5
      ) p ORDER BY p.published_at DESC, p.post_id DESC
    `, [id, type, after?.[0], after?.[1], limit + 1]);
    const photos = await readOwnerPhotos(client, rows.slice(0, limit).map(row => row.postId), id, expiresAt, origin, storage);
    return { value: page(rows, limit, row => postDto(row, photos.get(row.postId)), row => codec.encode(row.publishedAt, row.postId)) };
  }));

  app.get<{ Params: { postId: string } }>(`${api}/me/posts/:postId`, (request, reply) =>
    read(request, reply, async (client, id, expiresAt) => {
      const { postId } = request.params;
      if (!postId) return { status: 400 };
      const { rows } = await client.query<PostRow>(`
        SELECT ${postColumns}, p.private_note AS "privateNote", ${interactionColumns}
        FROM public.posts p WHERE p.author_account_id = $1 AND p.post_id = $2
      `, [id, postId]);
      if (!rows[0]) return { status: 404 };
      const photos = await readOwnerPhotos(client, [postId], id, expiresAt, origin, storage);
      return { value: postDto(rows[0], photos.get(postId)) };
    }));

  app.get<{ Params: { postId: string } }>(`${api}/me/posts/:postId/location`, (request, reply) =>
    read(request, reply, async (client, id) => {
      const value = await readPublishedPostLocation(client, id, request.params.postId);
      return value ? { value } : { status: 404 };
    }));

  app.get<{ Params: { postId: string }; Querystring: Query }>(`${api}/me/posts/:postId/interaction-history`,
    (request, reply) => read(request, reply, async (client, id) => {
      const { postId } = request.params;
      if (!postId) return { status: 400 };
      const owner = await client.query('SELECT post_id FROM public.posts WHERE author_account_id = $1 AND post_id = $2',
        [id, postId]);
      if (!owner.rowCount) return { status: 404 };
      const params = pagination(request.query);
      if (!params) return { status: 400 };
      const { limit, cursor } = params;
      const codec = cursorCodec(secret, ['listMyPostInteractionHistory', id, postId, 'occurredAt:eventId:desc', limit]);
      const after = cursor ? codec.decode(cursor) : undefined;
      if (cursor && !after) return { status: 400 };

      const { rows } = await client.query<HistoryRow | { eventId: null }>(`
        SELECT h.* FROM public.posts p LEFT JOIN LATERAL (
          SELECT e.event_id AS "eventId", e.interaction_id AS "interactionId",
            e.event_type AS type, e.occurred_at AS "occurredAt"
          FROM public.post_interaction_events e JOIN public.post_interactions i
            USING (interaction_kind, interaction_id, post_id)
          WHERE ${authorReadable}
            AND ($3::timestamptz IS NULL OR (e.occurred_at, e.event_id) < ($3, $4::text))
          ORDER BY e.occurred_at DESC, e.event_id DESC LIMIT $5
        ) h ON true WHERE p.author_account_id = $1 AND p.post_id = $2
        ORDER BY h."occurredAt" DESC, h."eventId" DESC
      `, [id, postId, after?.[0], after?.[1], limit + 1]);
      if (!rows.length) return { status: 404 };
      const events = rows.filter((row): row is HistoryRow => row.eventId !== null);
      return { value: page(events, limit, row => row, row => codec.encode(row.occurredAt, row.eventId)) };
    }));
}
