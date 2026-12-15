type Description = { postId: string; description: string };
type Score = { candidatePostId: string; score: number };
export type SemanticRank = (description: string, candidates: Description[]) => Promise<Score[]>;

export function createSemanticProvider(origin: string, token: string): SemanticRank {
  const service = new URL(origin);
  const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(service.hostname);
  if ((service.protocol !== 'https:' && !(local && service.protocol === 'http:'))
    || service.href !== service.origin + '/' || !/^[A-Za-z0-9_-]{32,}$/.test(token)) {
    throw new Error('Matching requires a service origin and a URL-safe service token of at least 32 characters.');
  }
  return async (description, candidates) => {
    const response = await fetch(new URL('/rank', service), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query: { description }, candidates }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error('Matching service request failed');
    const result = await response.json() as { items?: unknown } | null;
    if (!Array.isArray(result?.items)) throw new Error('Invalid matching service response');
    return result.items;
  };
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
  return { rank: createSemanticProvider(origin, token), minScore };
}
