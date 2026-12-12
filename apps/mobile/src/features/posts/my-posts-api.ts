import { gateway, gatewayFetch } from '../../shared/api/gateway';
import type { components } from './my-posts-api.generated';

type Schemas = components['schemas'];
export type MyPost = Schemas['MyPost'];
export type MyPostPage = Schemas['MyPostPage'];
export type HistoryPage = Schemas['MyPostInteractionHistory'];
export type HistoryEvent = Schemas['MyPostInteractionEvent'];
export type MatchSuggestions = Schemas['MatchSuggestions'];
export type PostType = MyPost['type'];

export class MyPostsError extends Error {
  constructor(readonly status: number) {
    super('My posts request failed');
  }
}

async function get<T>(path: string, token: string, signal: AbortSignal): Promise<T> {
  const response = await gatewayFetch(gateway(path), {
    signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (response.status !== 200) throw new MyPostsError(response.status);
  return response.json();
}

export function listMyPosts(token: string, type: PostType, cursor: string | null, signal: AbortSignal) {
  const query = 'type=' + type + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
  return get<MyPostPage>('me/posts?' + query, token, signal);
}

export function getMyPost(token: string, id: string, signal: AbortSignal) {
  return get<MyPost>('me/posts/' + encodeURIComponent(id), token, signal);
}

export function listMyPostMatchSuggestions(token: string, id: string, signal: AbortSignal) {
  return get<MatchSuggestions>('me/posts/' + encodeURIComponent(id) + '/match-suggestions', token, signal);
}

export function listMyPostHistory(token: string, id: string, cursor: string | null, signal: AbortSignal) {
  const path = 'me/posts/' + encodeURIComponent(id) + '/interaction-history';
  return get<HistoryPage>(path + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), token, signal);
}
