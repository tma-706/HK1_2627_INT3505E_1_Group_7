import type { FastifyInstance, FastifyRequest } from 'fastify';
import { api } from '../../shared/http/http.js';
import type { SessionAccess } from '../../shared/session-context.js';
import { registerSessionErrors, sessionHandler } from '../../shared/http/session-http.js';
import {
  agreeConversationHandover, cancelConversationMatch, getConversation, getConversationVerification, getMessage, listConversations, listMessages,
  sendMessage,
} from './claim-conversations.js';
import { listMyNotifications } from './message-notifications.js';

const conversations = api + '/conversations';
const conversation = conversations + '/:id';
const messages = conversation + '/messages';
const params = (request: FastifyRequest) => request.params as { id: string; messageId: string };
const query = (request: FastifyRequest) => request.query as { cursor?: unknown; limit?: unknown; matchSuggestions?: unknown };

export async function registerConversationRoutes(app: FastifyInstance, identity: SessionAccess, secret: string) {
  registerSessionErrors(app);
  app.get(api + '/me/notifications', sessionHandler(identity, false, async (request, context) =>
    ({ body: await listMyNotifications(context, query(request), secret) })));
  app.get(conversations, sessionHandler(identity, false, async (request, context) =>
    ({ body: await listConversations(context, query(request), secret) })));
  app.get(conversation, sessionHandler(identity, false, async (request, context) =>
    ({ body: await getConversation(context, params(request).id) })));
  app.put(conversation + '/handover-agreement', sessionHandler(identity, true, async (request, context) =>
    ({ body: await agreeConversationHandover(context, params(request).id, request.body) })));
  app.put(conversation + '/match-cancellation', sessionHandler(identity, true, async (request, context) =>
    ({ body: await cancelConversationMatch(context, params(request).id) })));
  app.get(conversation + '/verification', sessionHandler(identity, false, async (request, context) =>
    ({ body: await getConversationVerification(context, params(request).id) })));
  app.get(messages, sessionHandler(identity, false, async (request, context) =>
    ({ body: await listMessages(context, params(request).id, query(request), secret) })));
  app.post(messages, { bodyLimit: 24576 }, sessionHandler(identity, true, async (request, context) => {
    const message = await sendMessage(context, params(request).id, request.body);
    const location = `${conversations}/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.messageId)}`;
    return { status: 201, location, body: message };
  }));
  app.get(messages + '/:messageId', sessionHandler(identity, false, async (request, context) => {
    const { id, messageId } = params(request);
    return { body: await getMessage(context, id, messageId) };
  }));
}
