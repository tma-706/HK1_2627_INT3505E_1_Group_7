import type { FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import type { PoolClient } from 'pg';
import type { IdentityService } from '../identity/service.js';
import { bearer, invalidPathParameter, problem } from '../profile/http.js';
import { DraftError } from './draft-policy.js';

export type DraftContext = {
  client: PoolClient;
  accountId: string;
  expiresAt: Date;
  at: Date;
};

type PostResult<T = unknown> = { status?: number; location?: string; body: T };
type PostOperation<T> = (
  request: FastifyRequest, context: DraftContext,
) => Promise<T>;

export async function withPostSession<T>(identity: IdentityService, request: FastifyRequest,
  write: boolean, operation: PostOperation<T>): Promise<T> {
  const result = await identity.withSession(bearer(request.headers.authorization), write, async (client, account, session, at) => {
    if (invalidPathParameter(request.params)) throw new DraftError(400);
    return operation(request, { client, accountId: account.account_id, expiresAt: session.expires_at, at });
  });
  if (result.status !== 'allowed') throw new DraftError(result.status === 'forbidden' ? 403 : 401);
  return result.value;
}

export function draftHandler<T = unknown>(identity: IdentityService, write: boolean, operation: PostOperation<PostResult<T>>,
  finish?: (request: FastifyRequest, data: T) => Promise<PostResult>): RouteHandlerMethod {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const prepared = await withPostSession(identity, request, write, operation);
      const result = finish ? await finish(request, prepared.body) : prepared;
      if (result.location) reply.header('Location', result.location);
      return reply.code(result.status ?? 200).send(result.body);
    } catch (error) {
      if (error instanceof DraftError) {
        const field = error.field && error.code && { field: error.field, code: error.code, message: 'Dữ liệu chưa đạt yêu cầu.' };
        if (error.retryAfter !== undefined) reply.header('Retry-After', error.retryAfter);
        return problem(reply, error.status, field || undefined,
          !error.field && error.code ? error.code.toLowerCase().replaceAll('_', '-') :
            error.code === 'UPLOAD_GRANT_CONFLICT' ? 'upload-grant-conflict' : undefined);
      }
      request.log.error({ route: request.routeOptions.url }, 'Post draft operation did not complete');
      return problem(reply, 503);
    }
  };
}

export function registerDraftErrors(app: FastifyInstance) {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return problem(reply, 400);
    request.log.error({ route: request.routeOptions.url }, 'Post draft operation did not complete');
    return problem(reply, 503);
  });
}
