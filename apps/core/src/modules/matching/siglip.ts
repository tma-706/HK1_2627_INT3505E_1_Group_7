type Description = { postId: string; description: string };
type Score = { candidatePostId: string; score: number };
export type SemanticRank = (description: string, candidates: Description[]) => Promise<Score[]>;
type MatchingInput = { description: string; title?: string; imageBase64?: string };
export type ContextualRank = (query: MatchingInput, candidates: (MatchingInput & { postId: string })[]) => Promise<Score[]>;

function createMatchingProvider(origin: string, token: string): ContextualRank {
  const service = new URL(origin);
  const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(service.hostname);
  if ((service.protocol !== 'https:' && !(local && service.protocol === 'http:'))
    || service.href !== service.origin + '/' || !/^[A-Za-z0-9_-]{32,}$/.test(token)) {
    throw new Error('Matching requires a service origin and a URL-safe service token of at least 32 characters.');
  }
  return async (query, candidates) => {
    const response = await fetch(new URL('/rank', service), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, candidates }),
      redirect: 'error',
      signal: AbortSignal.timeout(query.title === undefined ? 20_000 : 50_000),
    });
    if (!response.ok) throw new Error('Matching service request failed');
    const result = await response.json() as { items?: unknown } | null;
    if (!Array.isArray(result?.items)) throw new Error('Invalid matching service response');
    return result.items;
  };
}

export function createSemanticProvider(origin: string, token: string): SemanticRank {
  const rank = createMatchingProvider(origin, token);
  return (description, candidates) => rank({ description }, candidates);
}

export function configuredSemanticMatcher() {
  const origin = process.env.LF_MATCHING_ORIGIN;
  const token = process.env.LF_MATCHING_TOKEN;
  if (!origin && !token) return;
  if (!origin || !token) throw new Error('Configure LF_MATCHING_ORIGIN and LF_MATCHING_TOKEN together');
  const minScore = Number(process.env.LF_MATCHING_MIN_SCORE || '0.90');
  if (!Number.isFinite(minScore) || minScore < -1 || minScore > 1) {
    throw new Error('LF_MATCHING_MIN_SCORE must be a cosine threshold in [-1, 1]');
  }
  const rankContextual = createMatchingProvider(origin, token);
  const rank: SemanticRank = (description, candidates) => rankContextual({ description }, candidates);
  return { rank, rankContextual, minScore };
}
