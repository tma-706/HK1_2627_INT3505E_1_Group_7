import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { api } from '../profile/http.js';
import { draftHandler, registerDraftErrors } from './draft-http.js';
import { bodyRecord, DraftError, requiredText } from './draft-policy.js';
import { changeReturn, closePost, getReturnRequest, listReturnReviews, reopenPost, reportReturn } from './post-returns.js';

const params = (request: FastifyRequest) => request.params as { postId: string; requestId: string };

export async function registerPostReturns(app: FastifyInstance, identity: IdentityService, secret: string) {
  registerDraftErrors(app);
  const posts = api + '/posts/:postId';
  const returns = posts + '/return-requests/:requestId';
  app.post(posts + '/closures', draftHandler(identity, true, async (request, context) =>
    ({ body: await closePost(context, params(request).postId, request.body) })));
  app.post(posts + '/reopenings', draftHandler(identity, true, async (request, context) =>
    ({ body: await reopenPost(context, params(request).postId) })));
  app.get(returns, draftHandler(identity, false, async (request, context) =>
    ({ body: await getReturnRequest(context, params(request).postId, params(request).requestId) })));
  function returnResult(_request: FastifyRequest, body: Awaited<ReturnType<typeof changeReturn>>) {
    if (!body) throw new DraftError(409, undefined, 'RETURN_CONFIRMATION_CONFLICT');
    return Promise.resolve({ body });
  }

  app.post(posts + '/return-confirmations', draftHandler(identity, true, async (request, context) => {
    const { requestId, expectedEffect } = bodyRecord(request.body, ['requestId', 'expectedEffect']);
    if (expectedEffect !== 'invite' && expectedEffect !== 'complete') throw new DraftError(400);
    return { body: await changeReturn(context, params(request).postId, requiredText(requestId, 'requestId', 1, 200), expectedEffect) };
  }, returnResult));
  app.put(returns + '/my-cancellation', draftHandler(identity, true, async (request, context) => {
    const { agreed } = bodyRecord(request.body, ['agreed']);
    if (agreed !== true) throw new DraftError(400);
    return { body: await changeReturn(context, params(request).postId, params(request).requestId, 'cancel') };
  }, returnResult));
  app.post(posts + '/reports', draftHandler(identity, true, async (request, context) => {
    const input = bodyRecord(request.body, ['reason', 'returnRequestId', 'note']);
    if (!Object.hasOwn(input, 'returnRequestId')) {
      if (typeof input.reason !== 'string' || !['spam', 'fraud', 'harmfulContent', 'other'].includes(input.reason)) {
        throw new DraftError(400);
      }
      if (input.note !== undefined) requiredText(input.note, 'note', 1, 4000);
      const visible = await context.client.query(`
        SELECT 1 FROM public.posts WHERE post_id = $1 AND type = 'found' AND status = 'open' AND visibility = 'visible'`,
      [params(request).postId]);
      // The UC22 public-report workflow is not enabled in this checkout.
      throw new DraftError(visible.rowCount ? 503 : 404);
    }
    const body = await reportReturn(context, params(request).postId, request.body);
    return { status: 201, location: api + '/me/reports/' + encodeURIComponent(body.reportId), body };
  }));
  app.get(api + '/admin/return-reviews', draftHandler(identity, false, async (request, context) =>
    ({ body: await listReturnReviews(context, request.query as { limit?: unknown; cursor?: unknown }, secret) })));
}
