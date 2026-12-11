import { readInteractionItem, type PostStorage } from '../posts/post-photos.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { agreeConversationHandover, cancelConversationMatch, getConversation, getConversationVerification, getMessage, listConversations, listMessages, sendMessage } from '../conversations/claim-conversations.js';
import { decideFinderResponse, readFinderResponse } from './finder-response-decisions.js';
import { reportMessage, getMyReportReceipt } from '../conversations/message-reports.js';
import { listMyNotifications } from '../conversations/message-notifications.js';
import type { IdentityService } from '../identity/service.js';
import { draftHandler, registerDraftErrors } from '../posts/draft-http.js';
import { api } from '../profile/http.js';
import { decideClaim, listMyClaims, listPostClaims } from './claim-decisions.js';

const claims = api + '/posts/:postId/claims';
const conversations = api + '/conversations';
const conversation = conversations + '/:id';
const messages = conversation + '/messages';
const params = (request: FastifyRequest) => request.params as { postId: string; claimId: string; id: string; messageId: string };
const query = (request: FastifyRequest) => request.query as { cursor?: unknown; limit?: unknown; role?: unknown };

export async function registerClaimConversationRoutes(app: FastifyInstance, identity: IdentityService, secret: string, origin?: string, storage?: PostStorage) {
  registerDraftErrors(app);
  if (origin) app.get(api + '/posts/:postId/interaction-item', draftHandler(identity, false, async (request, context) =>
    ({ body: await readInteractionItem(context, params(request).postId, origin, storage) })));
  app.get(claims, draftHandler(identity, false, async (request, context) =>
    ({ body: await listPostClaims(context, params(request).postId, query(request), secret) })));
  app.get(api + '/me/claims', draftHandler(identity, false, async (request, context) =>
    ({ body: await listMyClaims(context, query(request), secret) })));
  app.post(claims + '/:claimId/decisions', { bodyLimit: 1024 }, draftHandler(identity, true, async (request, context) => {
    const { postId, claimId } = params(request);
    return { body: await decideClaim(context, postId, claimId, request.body) };
  }));

  const responsePath = api + '/posts/:postId/finder-responses/:id';
  app.get(responsePath, draftHandler(identity, false, async (request, context) =>
    ({ body: await readFinderResponse(context, params(request).postId, params(request).id) })));
  app.post(responsePath + '/decisions', { bodyLimit: 1024 }, draftHandler(identity, true, async (request, context) =>
    ({ body: await decideFinderResponse(context, params(request).postId, params(request).id, request.body) })));
  app.get(api + '/me/notifications', draftHandler(identity, false, async (request, context) =>
    ({ body: await listMyNotifications(context, query(request), secret) })));
  app.get(conversations, draftHandler(identity, false, async (request, context) =>
    ({ body: await listConversations(context, query(request), secret) })));
  app.get(conversation, draftHandler(identity, false, async (request, context) =>
    ({ body: await getConversation(context, params(request).id) })));
  app.put(conversation + '/handover-agreement', draftHandler(identity, true, async (request, context) =>
    ({ body: await agreeConversationHandover(context, params(request).id) })));
  app.put(conversation + '/match-cancellation', draftHandler(identity, true, async (request, context) =>
    ({ body: await cancelConversationMatch(context, params(request).id) })));
  app.get(conversation + '/verification', draftHandler(identity, false, async (request, context) =>
    ({ body: await getConversationVerification(context, params(request).id) })));
  app.get(messages, draftHandler(identity, false, async (request, context) =>
    ({ body: await listMessages(context, params(request).id, query(request), secret) })));
  app.post(messages, { bodyLimit: 24576 }, draftHandler(identity, true, async (request, context) => {
    const message = await sendMessage(context, params(request).id, request.body);
    const location = `${conversations}/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.messageId)}`;
    return { status: 201, location, body: message };
  }));
  app.post(messages + '/:messageId/reports', draftHandler(identity, true, async (request, context) => {
    const { id, messageId } = params(request);
    const body = await reportMessage(context, id, messageId, request.body);
    return { status: 201, location: `${api}/me/reports/${encodeURIComponent(body.reportId)}`, body };
  }));
  app.get(api + '/me/reports/:id', draftHandler(identity, false, async (request, context) =>
    ({ body: await getMyReportReceipt(context, params(request).id) })));
  app.get(messages + '/:messageId', draftHandler(identity, false, async (request, context) => {
    const { id, messageId } = params(request);
    return { body: await getMessage(context, id, messageId) };
  }));
}
