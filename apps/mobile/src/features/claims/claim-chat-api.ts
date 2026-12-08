import { gateway, gatewayFetch } from '../../api/gateway';
import type { components } from './claim-chat-api.generated';
import type { components as profileComponents } from '../profile/profile-api.generated';

type Schemas = components['schemas'];
export type Claim = Schemas['Claim'];
export type ClaimSummary = Schemas['ClaimSummary'];
export type Conversation = Schemas['Conversation'];
export type Message = Schemas['Message'];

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

export function getConversation(token: string, conversationId: string, signal: AbortSignal) {
  return request<Conversation>(token, conversationPath(conversationId), signal, 200);
}

export function getConversationVerification(token: string, conversationId: string, signal: AbortSignal) {
  return request<Schemas['ConversationVerification']>(token, `${conversationPath(conversationId)}/verification`, signal, 200);
}

export function listMessages(token: string, conversationId: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['MessagePage']>(token, pagePath(`${conversationPath(conversationId)}/messages`, cursor), signal, 200);
}

export function sendMessage(token: string, conversationId: string, body: Schemas['MessageWrite'], signal: AbortSignal) {
  return request<Message>(token, `${conversationPath(conversationId)}/messages`, signal, 201, body);
}

export type ReturnRequest = Schemas['ParticipantReturnRequest'];
export type ReturnEffect = Schemas['ReturnConfirmation']['expectedEffect'];
export type Notification = NonNullable<Schemas['NotificationPage']['items']>[number];
export type FinderResponse = Schemas['FinderResponse'];

export function confirmReturn(token: string, postId: string, body: Schemas['ReturnConfirmation'], signal: AbortSignal) {
  return request<ReturnRequest>(token, `${postPath(postId)}/return-confirmations`, signal, 200, body);
}

export function cancelReturn(token: string, postId: string, requestId: string, signal: AbortSignal) {
  const body: Schemas['ReturnCancellation'] = { agreed: true };
  return request<ReturnRequest>(token,
    `${postPath(postId)}/return-requests/${encodeURIComponent(requestId)}/my-cancellation`, signal, 200, body, 'PUT');
}

export function reportReturn(token: string, postId: string, returnRequestId: string, note: string, signal: AbortSignal) {
  return request<Schemas['ReportReceipt']>(token, `${postPath(postId)}/reports`, signal, 201,
    { reason: 'other', returnRequestId, ...(note.trim() ? { note: note.trim() } : {}) });
}

export function listNotifications(token: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['NotificationPage']>(token, pagePath('me/notifications', cursor), signal, 200);
}

const responsePath = (postId: string, id: string) => `${postPath(postId)}/finder-responses/${encodeURIComponent(id)}`;

export function getFinderResponse(token: string, postId: string, id: string, signal: AbortSignal) {
  return request<FinderResponse>(token, responsePath(postId, id), signal, 200);
}

export function listPostResponses(token: string, postId: string, cursor: string | null, signal: AbortSignal) {
  return request<Schemas['FinderResponsePage']>(token, pagePath(`${postPath(postId)}/finder-responses`, cursor), signal, 200);
}

export function decideFinderResponse(token: string, postId: string, id: string,
  body: Schemas['FinderResponseDecision'], signal: AbortSignal) {
  return request<FinderResponse>(token, `${responsePath(postId, id)}/decisions`, signal, 200, body);
}
