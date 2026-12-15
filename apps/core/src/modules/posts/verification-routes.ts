import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { sessionHandler, registerSessionErrors } from '../../shared/http/session-http.js';
import { OperationError } from '../../shared/operation-error.js';
import { verificationTexts } from './draft-policy.js';
import { foundPost, publishedQuestions, replacePublishedQuestions, requireEditableQuestions } from './published-questions.js';

const base = `${api}/posts/:postId`;
const params = (request: FastifyRequest) => request.params as { postId: string };

export async function registerVerificationRoutes(app: FastifyInstance, identity: SessionAccess) {
  registerSessionErrors(app);
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ route: request.routeOptions.url, status: reply.statusCode, elapsedMs: reply.elapsedTime },
      'Verification operation completed');
  });
  app.get(base + '/verification-questions', sessionHandler(identity, false, async (request, context) => {
    const { postId } = params(request);
    await foundPost(context, postId, 'author', 'share');
    const questions = await publishedQuestions(context.client, postId);
    if (!questions.length) throw new OperationError(404);
    return { body: { questions } };
  }));
  app.put(base + '/verification-questions', { bodyLimit: 24576 }, sessionHandler(identity, true, async (request, context) => {
    const { postId } = params(request);
    requireEditableQuestions(await foundPost(context, postId, 'author', 'write'));
    return { body: { questions: await replacePublishedQuestions(context.client, postId, verificationTexts(request.body)) } };
  }));
}
