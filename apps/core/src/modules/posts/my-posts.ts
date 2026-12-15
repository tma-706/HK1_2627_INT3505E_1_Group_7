import { lostDeadline, renewLostSearch } from './lost-expiry.js';
import { sessionHandler, withRequestSession } from '../../shared/http/session-http.js';
import { OperationError } from '../../shared/operation-error.js';
import { returnActions } from './post-returns.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import type { SessionAccess } from '../../shared/session-context.js';
import { cursorCodec, page, pagination } from '../../shared/pagination.js';
import { api, bearer, invalidPathParameter, problem, sessionProblem } from '../../shared/http/http.js';
import { readOwnerPhotos, type PostStorage, type postPhoto } from './post-photos.js';
import { readPublishedPostLocation } from './published-post-location.js';

type PostType = 'lost' | 'found';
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
  lostSearchExpiresAt: Date | null;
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
  p.status, p.visibility, p.custody,
  CASE WHEN p.type='lost' THEN ${lostDeadline('p')} END AS "lostSearchExpiresAt"`;
// Code shared by the count, accepted interaction and history projections.
const authorReadable = 'i.post_id = p.post_id AND i.author_readable';
const interactionColumns = `
  (SELECT count(*)::integer FROM public.post_interactions i
    WHERE ${authorReadable} AND i.status = 'pending') AS "pendingCount",
  (SELECT min(i.interaction_id) FROM public.post_interactions i
    WHERE ${authorReadable} AND i.status IN ('approved', 'accepted') HAVING count(*) = 1) AS "acceptedInteractionId"`;

function postDto({ custody, privateNote, occurredUntil, lostSearchExpiresAt, pendingCount, publicLocationLabel, ...post }: PostRow, photos: ReturnType<typeof postPhoto>[] = []) {
  return {
    ...post, photos,
    ...(publicLocationLabel && { publicLocationLabel }),
    ...(lostSearchExpiresAt && { lostSearchExpiresAt }),
    ...(occurredUntil && { occurredUntil }),
    newClaimCount: post.type === 'found' ? pendingCount : 0,
    newResponseCount: post.type === 'lost' ? pendingCount : 0,
    ...(custody !== null ? { custody } : {}),
    ...(privateNote != null && post.type === 'found' ? { privateNote } : {}),
  };
}

type Result = { status: 400 | 404 } | { value: unknown };

export async function registerMyPosts(app: FastifyInstance, identity: SessionAccess, secret: string, origin: string, storage?: PostStorage) {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ route: request.routeOptions.url, status: reply.statusCode,
      elapsedMs: reply.elapsedTime }, 'My posts request completed');
  });

  async function read(request: FastifyRequest, reply: FastifyReply,
    operation: (client: PoolClient, accountId: string, expiresAt: Date) => Promise<Result>) {
    try {
      const result = await identity.withSession(bearer(request.headers.authorization), false,
        async (client, account, session): Promise<Result> => {
          if (invalidPathParameter(request.params)) return { status: 400 };
          return operation(client, account.account_id, session.expires_at);
        });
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
    const codec = cursorCodec(secret, ['uc08-v1', 'listMyPosts', id, type ?? null, 'publishedAt:postId:desc', limit]);
    const after = cursor ? codec.decode(cursor) : undefined;
    if (cursor && !after) return { status: 400 };

    const { rows } = await client.query<PostRow>(`
      SELECT ${postColumns}, ${interactionColumns} FROM (
        SELECT post_id, type, title, description, category_id, area_id, public_location_label,
          occurred_at, occurred_until, lost_renewed_until, published_at, status, visibility, custody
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
      return { value: { ...postDto(rows[0], photos.get(postId)), returnActions: await returnActions(client, postId, id) } };
    }));

  app.put(`${api}/me/posts/:postId/search-renewal`, sessionHandler(identity, true, async (request, context) => ({
    body: await renewLostSearch(context, (request.params as { postId: string }).postId),
  })));

  app.get<{ Params: { postId: string; imageId: string } }>(`${api}/me/posts/:postId/photos/:imageId`,
    async (request, reply) => {
      reply.header('X-Content-Type-Options', 'nosniff');
      try {
        const { postId, imageId } = request.params;
        const key = await withRequestSession(identity, request, false, async (_request, { client, accountId }) => {
          const { rows: [photo] } = await client.query<{ rendition_key: string }>(`
            SELECT photo.rendition_key
            FROM public.published_post_photos photo JOIN public.posts post USING (post_id)
            WHERE post.author_account_id = $1 AND photo.post_id = $2 AND photo.image_id = $3
          `, [accountId, postId, imageId]);
          return photo?.rendition_key;
        });
        if (!key) return problem(reply, 404);
        const bytes = await storage?.readAvatar(key);
        return bytes ? reply.type('image/webp').send(bytes) : problem(reply, 503);
      } catch (error) {
        if (error instanceof OperationError) return problem(reply, error.status);
        request.log.error('Owner post photo could not be loaded');
        return problem(reply, 503);
      }
    });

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
      const codec = cursorCodec(secret, ['uc08-v1', 'listMyPostInteractionHistory', id, postId, 'occurredAt:eventId:desc', limit]);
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
