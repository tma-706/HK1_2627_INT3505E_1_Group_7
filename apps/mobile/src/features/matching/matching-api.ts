import { gateway, gatewayFetch, gatewayReadTimeoutMs } from '../../shared/api/gateway';
import type { components } from '../posts/my-posts-api.generated';

export type MatchSuggestions = components['schemas']['MatchSuggestions'];

export class MatchingError extends Error {
  constructor(readonly status: number) {
    super('Matching request failed');
  }
}

export async function listMatchSuggestions(token: string, id: string, signal: AbortSignal): Promise<MatchSuggestions> {
  const path = gateway('me/posts/' + encodeURIComponent(id) + '/match-suggestions');
  const response = await gatewayFetch(path, {
    signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new MatchingError(response.status);
  return response.json();
}

export async function setFoundPostDismissed(token: string, id: string, dismissed: boolean) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), gatewayReadTimeoutMs);
  try {
    const response = await gatewayFetch(gateway('me/dismissed-found-posts/' + encodeURIComponent(id)), {
      method: dismissed ? 'PUT' : 'DELETE',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status !== 204) throw new MatchingError(response.status);
  } finally {
    clearTimeout(timeout);
  }
}
