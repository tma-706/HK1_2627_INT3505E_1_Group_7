import type { FastifyInstance } from 'fastify';
import { api } from '../http.js';
import type { IdentityService } from '../identity/service.js';
import { sessionHandler } from '../session-http.js';
import { dismissFoundPost, restoreFoundPost } from './dismissed-found-posts.js';

export async function registerDismissalRoutes(app: FastifyInstance, identity: IdentityService) {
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
