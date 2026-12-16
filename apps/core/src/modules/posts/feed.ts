import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { searchRadius } from '@lost-found/post-rules/geo';
import { invalidPathParameter, sessionProblem } from '../../shared/http/http.js';
import type { SessionAccess } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { withRequestSession } from '../../shared/http/session-http.js';
import { setFoundPostViewer } from './dismissed-found-posts.js';
import { prepareFeedQuery, readPublicFeed, readPublicPost, type FeedQuery } from './public-posts.js';

const nonempty = { type: 'string', minLength: 1 };
const dateTime = { type: 'string', format: 'date-time' };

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

export function registerPosts(app: FastifyInstance, db: Pool, cursorSecret: string, origin: string, identity?: SessionAccess) {
  app.get<{ Params: { postId: string } }>('/api/v1/posts/:postId', {
    attachValidation: true,
    schema: { params: { type: 'object', required: ['postId'], properties: { postId: nonempty } } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.validationError || invalidPathParameter(request.params)) return problem(reply, 400);
    try {
      const post = await readPublicPost(db, request.params.postId, origin);
      return post ?? problem(reply, 404);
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

    try {
      const query = prepareFeedQuery(request.query);
      if (!identity || !request.headers.authorization) return await readPublicFeed(db, query, cursorSecret, origin);
      return await withRequestSession(identity, request, false, async (_request, { client, accountId }) => {
        await setFoundPostViewer(client, accountId);
        return readPublicFeed(client, query, cursorSecret, origin, accountId);
      });
    } catch (error) {
      if (error instanceof OperationError) {
        if (error.status === 400) return problem(reply, 400);
        if (error.status === 401 || error.status === 403) {
          return sessionProblem(reply, error.status === 401 ? 'invalidSession' : 'forbidden');
        }
      }
      request.log.error('Public feed database query failed');
      return problem(reply, 503);
    }
  });
}
