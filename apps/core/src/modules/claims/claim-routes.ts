import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { api } from '../http.js';
import type { IdentityService } from '../identity/service.js';
import { registerSessionErrors, sessionHandler } from '../session-http.js';
import { decideClaim, listMyClaims, listPostClaims } from './claim-decisions.js';
import { decideFinderResponse, readFinderResponse } from './finder-response-decisions.js';
import { claimQuestions, readVerificationClaim, submitVerificationClaim } from './verification-claims.js';

const base = api + '/posts/:postId';
const claims = base + '/claims';
const params = (request: FastifyRequest) => request.params as { postId: string; claimId: string; id: string };
const query = (request: FastifyRequest) => request.query as { cursor?: unknown; limit?: unknown; role?: unknown };

const verificationResponse = {
  async onResponse(request: FastifyRequest, reply: FastifyReply) {
    request.log.info({ route: request.routeOptions.url, status: reply.statusCode, elapsedMs: reply.elapsedTime },
      'Verification operation completed');
  },
};

export async function registerClaimRoutes(app: FastifyInstance, identity: IdentityService, secret: string) {
  registerSessionErrors(app);
  app.get(base + '/claim-questions', verificationResponse, sessionHandler(identity, false, async (request, context) =>
    ({ body: { questions: await claimQuestions(context, params(request).postId) } })));
  app.post(claims, { ...verificationResponse, bodyLimit: 24576 }, sessionHandler(identity, true, async (request, context) => {
    const { postId } = params(request);
    const claim = await submitVerificationClaim(context, postId, request.body);
    return { status: 201, location: `${api}/posts/${encodeURIComponent(postId)}/claims/${claim.claimId}`, body: claim };
  }));
  app.get(claims + '/:claimId', verificationResponse, sessionHandler(identity, false, async (request, context) => {
    const { postId, claimId } = params(request);
    return { body: await readVerificationClaim(context, postId, claimId) };
  }));

  app.get(claims, sessionHandler(identity, false, async (request, context) =>
    ({ body: await listPostClaims(context, params(request).postId, query(request), secret) })));
  app.get(api + '/me/claims', sessionHandler(identity, false, async (request, context) =>
    ({ body: await listMyClaims(context, query(request), secret) })));
  app.post(claims + '/:claimId/decisions', { bodyLimit: 1024 }, sessionHandler(identity, true, async (request, context) => {
    const { postId, claimId } = params(request);
    return { body: await decideClaim(context, postId, claimId, request.body) };
  }));

  const responsePath = api + '/posts/:postId/finder-responses/:id';
  app.get(responsePath, sessionHandler(identity, false, async (request, context) =>
    ({ body: await readFinderResponse(context, params(request).postId, params(request).id) })));
  app.post(responsePath + '/decisions', { bodyLimit: 1024 }, sessionHandler(identity, true, async (request, context) =>
    ({ body: await decideFinderResponse(context, params(request).postId, params(request).id, request.body) })));
}
