import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { readInteractionItem, type PostStorage } from '../posts/post-photos.js';
import { api } from '../../shared/http/http.js';
import type { SessionAccess } from '../../shared/session-context.js';
import { registerSessionErrors, sessionHandler } from '../../shared/http/session-http.js';
import { decideClaim, listMyClaims, listPostClaims } from './claim-decisions.js';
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

export async function registerClaimRoutes(app: FastifyInstance, identity: SessionAccess, secret: string, origin: string, storage?: PostStorage) {
  registerSessionErrors(app);
  app.get(base + '/interaction-item', sessionHandler(identity, false, async (request, context) =>
    ({ body: await readInteractionItem(context, params(request).postId, origin, storage) })));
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
}
