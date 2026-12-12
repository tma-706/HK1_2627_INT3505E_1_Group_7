import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { api } from '../http.js';
import { sessionHandler, registerSessionErrors } from '../session-http.js';
import { OperationError } from '../operation-error.js';
import { bodyRecord, requiredText } from '../request-body.js';
import { changeReturn, closePost, getReturnRequest, reopenPost } from './post-returns.js';

const params = (request: FastifyRequest) => request.params as { postId: string; requestId: string };

export async function registerPostReturns(app: FastifyInstance, identity: IdentityService) {
  registerSessionErrors(app);
  const posts = api + '/posts/:postId';
  const returns = posts + '/return-requests/:requestId';
  app.post(posts + '/closures', sessionHandler(identity, true, async (request, context) =>
    ({ body: await closePost(context, params(request).postId, request.body) })));
  app.post(posts + '/reopenings', sessionHandler(identity, true, async (request, context) =>
    ({ body: await reopenPost(context, params(request).postId) })));
  app.get(returns, sessionHandler(identity, false, async (request, context) =>
    ({ body: await getReturnRequest(context, params(request).postId, params(request).requestId) })));
  app.post(posts + '/return-confirmations', sessionHandler(identity, true, async (request, context) => {
    const { requestId } = bodyRecord(request.body, ['requestId']);
    return { body: await changeReturn(context, params(request).postId, requiredText(requestId, 'requestId', 1, 200)) };
  }));
  app.put(returns + '/my-cancellation', sessionHandler(identity, true, async (request, context) => {
    const { agreed } = bodyRecord(request.body, ['agreed']);
    if (typeof agreed !== 'boolean') throw new OperationError(400);
    return { body: await changeReturn(context, params(request).postId, params(request).requestId, agreed) };
  }));
}
