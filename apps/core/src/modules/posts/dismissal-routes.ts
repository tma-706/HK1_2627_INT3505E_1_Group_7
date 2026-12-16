import type { FastifyInstance } from 'fastify';
import { api } from '../../shared/http/http.js';
import type { SessionAccess } from '../../shared/session-context.js';
import { sessionHandler, registerSessionErrors } from '../../shared/http/session-http.js';
import { dismissFoundPost, restoreFoundPost } from './dismissed-found-posts.js';

export async function registerDismissalRoutes(app: FastifyInstance, identity: SessionAccess) {
  registerSessionErrors(app);
  const path = `${api}/me/dismissed-found-posts/:postId`;
  app.put(path, sessionHandler(identity, true, async (request, context) => {
    await dismissFoundPost(context, (request.params as { postId: string }).postId);
    return { status: 204, body: undefined };
  }));
  app.delete(path, sessionHandler(identity, true, async (request, context) => {
    await restoreFoundPost(context, (request.params as { postId: string }).postId);
    return { status: 204, body: undefined };
  }));
}
