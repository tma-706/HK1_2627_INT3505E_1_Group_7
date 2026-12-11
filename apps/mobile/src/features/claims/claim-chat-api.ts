import { gateway, gatewayFetch } from '../../shared/api/gateway';
import type { components } from './claim-chat-api.generated';
import type { components as profileComponents } from '../profile/profile-api.generated';

type Schemas = components['schemas'];
export type Claim = Schemas['Claim'];
export type ClaimSummary = Schemas['ClaimSummary'];
export type Conversation = Schemas['Conversation'];
export type Message = Schemas['Message'];
export type Notification = Schemas['Notification'];

export class ClaimChatError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly answersCode?: string;
  readonly retryAfter?: number;

  constructor(status: number, code?: string, answersCode?: string, retryAfter?: number) {
    super('Claim or conversation request failed');
    this.status = status;
    this.code = code;
    this.answersCode = answersCode;
    this.retryAfter = retryAfter;
  }
}

async function request<T>(token: string, path: string, signal: AbortSignal, expected: number, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
    Authorization: `Bearer ${token}`,
  };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await gatewayFetch(gateway(path), {
    method, headers, cache: 'no-store', signal, body: body && JSON.stringify(body),
  });
  if (response.status !== expected) {
    const problem: Partial<profileComponents['schemas']['Problem']> | undefined = await response.json().catch(() => undefined);
    const delay = response.status === 429 ? response.headers.get('Retry-After')?.trim() : undefined;
    const seconds = delay && /^\d+$/.test(delay) ? Number(delay) : 0;
    const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 30 * 86_400 ? seconds : undefined;
    const answersCode = Array.isArray(problem?.errors)
      ? problem.errors.find(field => field?.field === 'answers')?.code : undefined;
    throw new ClaimChatError(response.status, typeof problem?.code === 'string' ? problem.code : undefined,
      typeof answersCode === 'string' ? answersCode : undefined, retryAfter);
  }
  return response.json();
}

function pagePath(path: string, cursor: string | null) {
  return cursor ? `${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : path;
}

const postPath = (id: string) => `posts/${encodeURIComponent(id)}`;
const claimPath = (postId: string, claimId: string) => `${postPath(postId)}/claims/${encodeURIComponent(claimId)}`;
const conversationPath = (id: string) => `conversations/${encodeURIComponent(id)}`;

export function getVerificationQuestions(token: string, postId: string, review: boolean, signal: AbortSignal) {
  const resource = review ? 'verification-questions' : 'claim-questions';
  return request<Schemas['VerificationQuestions']>(token, `${postPath(postId)}/${resource}`, signal, 200);
}

export function submitClaim(token: string, postId: string, body: Schemas['ClaimAnswerSubmission'], signal: AbortSignal) {
  return request<Claim>(token, `${postPath(postId)}/claims`, signal, 201, body);
}

export function listMyClaims(token: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['MyClaimPage']>(token, pagePath('me/claims?role=sent', cursor), signal, 200);
}

export function listPostClaims(token: string, postId: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['ClaimPage']>(token, pagePath(`${postPath(postId)}/claims`, cursor), signal, 200);
}

export function getClaim(token: string, postId: string, claimId: string, signal: AbortSignal) {
  return request<Claim>(token, claimPath(postId, claimId), signal, 200);
}

export function decideClaim(token: string, postId: string, claimId: string, body: Schemas['ClaimDecision'], signal: AbortSignal) {
  return request<Claim>(token, `${claimPath(postId, claimId)}/decisions`, signal, 200, body);
}

export function listConversations(token: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['ConversationPage']>(token, pagePath('conversations', cursor), signal, 200);
}

export function listNotifications(token: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['NotificationPage']>(token, pagePath('me/notifications', cursor), signal, 200);
}

export function getConversation(token: string, conversationId: string, signal: AbortSignal) {
  return request<Conversation>(token, conversationPath(conversationId), signal, 200);
}

export function agreeConversationHandover(token: string, conversationId: string, signal: AbortSignal) {
  return request<Conversation>(token, `${conversationPath(conversationId)}/handover-agreement`, signal, 200, undefined, 'PUT');
}

export function cancelConversationMatch(token: string, conversationId: string, signal: AbortSignal) {
  return request<Conversation>(token, `${conversationPath(conversationId)}/match-cancellation`, signal, 200, undefined, 'PUT');
}

export function getConversationVerification(token: string, conversationId: string, signal: AbortSignal) {
  return request<Schemas['ConversationVerification']>(token, `${conversationPath(conversationId)}/verification`, signal, 200);
}

export function listMessages(token: string, conversationId: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['MessagePage']>(token, pagePath(`${conversationPath(conversationId)}/messages`, cursor), signal, 200);
}

export async function getMessagePreview(token: string, conversationId: string, signal: AbortSignal) {
  const path = `${conversationPath(conversationId)}/messages?limit=1`;
  const page = await request<Schemas['MessagePage']>(token, path, signal, 200);
  return page.items[0]?.text;
}

export function sendMessage(token: string, conversationId: string, body: Schemas['MessageWrite'], signal: AbortSignal) {
  return request<Message>(token, `${conversationPath(conversationId)}/messages`, signal, 201, body);
}


export function getFinderResponse(token: string, postId: string, responseId: string, signal: AbortSignal) {
  return request<Schemas['FinderResponse']>(token,
    `${postPath(postId)}/finder-responses/${encodeURIComponent(responseId)}`, signal, 200);
}


export function getInteractionItem(token: string, postId: string, signal: AbortSignal) {
  return request<Schemas['InteractionItem']>(token, `${postPath(postId)}/interaction-item`, signal, 200);
}
