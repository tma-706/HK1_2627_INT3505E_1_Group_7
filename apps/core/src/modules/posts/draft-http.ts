import type { FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import type { PoolClient } from 'pg';
import type { IdentityService } from '../identity/service.js';
import { bearer, problem, sessionProblem } from '../profile/http.js';
import { DraftError } from './draft-policy.js';

export type DraftContext = {
  client: PoolClient;
  accountId: string;
  expiresAt: Date;
  at: Date;
};

export function draftHandler(identity: IdentityService, write: boolean, operation: (
  request: FastifyRequest, context: DraftContext,
) => Promise<{ status?: number; location?: string; body: unknown }>): RouteHandlerMethod {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const result = await identity.withSession(bearer(request.headers.authorization), write, (client, account, session, at) =>
        operation(request, { client, accountId: account.account_id, expiresAt: session.expires_at, at }));
      if (result.status !== 'allowed') return sessionProblem(reply, result.status);
      if (result.value.location) reply.header('Location', result.value.location);
      return reply.code(result.value.status ?? 200).send(result.value.body);
    } catch (error) {
      if (error instanceof DraftError) {
        const field = error.field && error.code && { field: error.field, code: error.code, message: 'Dữ liệu chưa đạt yêu cầu.' };
        return problem(reply, error.status, field || undefined,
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
