import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { api } from '../http.js';
import { sessionHandler, registerSessionErrors } from '../session-http.js';
import { OperationError } from '../operation-error.js';
import { bodyRecord, requiredText } from '../request-body.js';
import { changeReturn, closePost, getReturnRequest, reopenPost, reportReturn } from './post-returns.js';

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
  app.post(posts + '/reports', sessionHandler(identity, true, async (request, context) => {
    const input = bodyRecord(request.body, ['reason', 'returnRequestId', 'note']);
    if (!Object.hasOwn(input, 'returnRequestId')) {
      if (typeof input.reason !== 'string' || !['spam', 'fraud', 'harmfulContent', 'other'].includes(input.reason)) {
        throw new OperationError(400);
      }
      if (input.note !== undefined) requiredText(input.note, 'note', 1, 4000);
      const visible = await context.client.query(`
        SELECT 1 FROM public.posts WHERE post_id = $1 AND type = 'found' AND status = 'open' AND visibility = 'visible'`,
      [params(request).postId]);
      // The UC22 public-report workflow is not enabled in this checkout.
      throw new OperationError(visible.rowCount ? 503 : 404);
    }
    const body = await reportReturn(context, params(request).postId, request.body);
    return { status: 201, location: api + '/me/reports/' + encodeURIComponent(body.reportId), body };
  }));
}
