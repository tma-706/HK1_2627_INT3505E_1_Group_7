import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { claimQuestions, readVerificationClaim, submitVerificationClaim } from '../claims/verification-claims.js';
import { api } from '../profile/http.js';
import { draftHandler, registerDraftErrors } from './draft-http.js';
import { DraftError, verificationTexts } from './draft-policy.js';
import type { PostStorage } from './post-photos.js';
import { foundPost, publishedQuestions, replacePublishedQuestions, requireEditableQuestions } from './published-questions.js';
import { verificationSuggestions, type QuestionProvider } from './verification-suggestions.js';

const base = `${api}/posts/:postId`;
const params = (request: FastifyRequest) => request.params as { postId: string; claimId: string };

export async function registerVerificationRoutes(app: FastifyInstance, identity: IdentityService, provider?: QuestionProvider,
  storage?: PostStorage) {
  registerDraftErrors(app);
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ route: request.routeOptions.url, status: reply.statusCode, elapsedMs: reply.elapsedTime },
      'Verification operation completed');
  });
  app.get(base + '/verification-questions', draftHandler(identity, false, async (request, context) => {
    const { postId } = params(request);
    await foundPost(context, postId, 'author', 'share');
    const questions = await publishedQuestions(context.client, postId);
    if (!questions.length) throw new DraftError(404);
    return { body: { questions } };
  }));
  app.put(base + '/verification-questions', { bodyLimit: 24576 }, draftHandler(identity, true, async (request, context) => {
    const { postId } = params(request);
    requireEditableQuestions(await foundPost(context, postId, 'author', 'write'));
    return { body: { questions: await replacePublishedQuestions(context.client, postId, verificationTexts(request.body)) } };
  }));
  app.post(base + '/verification-question-suggestions', verificationSuggestions(identity, async (request, context, recheck) => {
    const { postId } = params(request);
    const post = await foundPost(context, postId, 'author', recheck ? 'share' : 'read');
    requireEditableQuestions(post);
    const publicData = post.visibility === 'visible';
    const { rows } = publicData && provider ? await context.client.query<{ rendition_key: string }>(`
      SELECT rendition_key FROM public.published_post_photos WHERE post_id = $1 ORDER BY position LIMIT 5`,
    [postId]) : { rows: [] };
    const renditionKeys = rows.map(photo => photo.rendition_key);
    return {
      revision: JSON.stringify([post.verification_revision, post.description, post.visibility, post.status, renditionKeys]),
      input: publicData ? { description: post.description, renditionKeys } : null,
    };
  }, provider, storage));
  app.get(base + '/claim-questions', draftHandler(identity, false, async (request, context) =>
    ({ body: { questions: await claimQuestions(context, params(request).postId) } })));
  app.post(base + '/claims', { bodyLimit: 24576 }, draftHandler(identity, true, async (request, context) => {
    const { postId } = params(request);
    const claim = await submitVerificationClaim(context, postId, request.body);
    return { status: 201, location: `${api}/posts/${encodeURIComponent(postId)}/claims/${claim.claimId}`, body: claim };
  }));
  app.get(base + '/claims/:claimId', draftHandler(identity, false, async (request, context) => {
    const { postId, claimId } = params(request);
    return { body: await readVerificationClaim(context, postId, claimId) };
  }));
}
