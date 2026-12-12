import type { FastifyInstance, FastifyReply, FastifyRequest, RouteHandlerMethod } from 'fastify';
import type { IdentityService } from './identity/service.js';
import { bearer, invalidPathParameter, problem } from './http.js';
import { OperationError } from './operation-error.js';
import type { SessionContext } from './session-context.js';

type SessionResponse<T = unknown> = { status?: number; location?: string; body: T };
type SessionOperation<T> = (
  request: FastifyRequest, context: SessionContext,
) => Promise<T>;

export async function withRequestSession<T>(identity: IdentityService, request: FastifyRequest,
  write: boolean, operation: SessionOperation<T>): Promise<T> {
  const result = await identity.withSession(bearer(request.headers.authorization), write, async (client, account, session, at) => {
    if (invalidPathParameter(request.params)) throw new OperationError(400);
    return operation(request, { client, accountId: account.account_id, expiresAt: session.expires_at, at });
  });
  if (result.status !== 'allowed') throw new OperationError(result.status === 'forbidden' ? 403 : 401);
  return result.value;
}

export function sessionHandler<T = unknown>(identity: IdentityService, write: boolean, operation: SessionOperation<SessionResponse<T>>,
  finish?: (request: FastifyRequest, data: T) => Promise<SessionResponse>): RouteHandlerMethod {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const prepared = await withRequestSession(identity, request, write, operation);
      const result = finish ? await finish(request, prepared.body) : prepared;
      if (result.location) reply.header('Location', result.location);
      return reply.code(result.status ?? 200).send(result.body);
    } catch (error) {
      if (error instanceof OperationError) {
        const { code, field, status } = error;
        const fieldError = field && code
          ? { field, code, message: 'Dữ liệu chưa đạt yêu cầu.' }
          : undefined;
        const slug = !field || code === 'UPLOAD_GRANT_CONFLICT'
          ? code?.toLowerCase().replaceAll('_', '-')
          : undefined;
        if (error.retryAfter !== undefined) reply.header('Retry-After', error.retryAfter);
        return problem(reply, status, fieldError, slug);
      }
      request.log.error({ route: request.routeOptions.url }, 'Session operation did not complete');
      return problem(reply, 503);
    }
  };
}

export function registerSessionErrors(app: FastifyInstance) {
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return problem(reply, 400);
    request.log.error({ route: request.routeOptions.url }, 'Session operation did not complete');
    return problem(reply, 503);
  });
}
