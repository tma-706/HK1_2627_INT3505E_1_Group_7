import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { maskText } from '@lost-found/post-rules/text';
import type { IdentityService } from '../identity/service.js';
import { api, bearer, invalidPathParameter, problem, sessionProblem } from '../http.js';
import { publicCondition } from './feed.js';

const galleryLimit = 200;
const suggestionLimit = 5;
type Description = { postId: string; description: string };
type Score = { candidatePostId: string; score: number };
type FoundPost = Description & { title: string; areaId: string; occurredAt: Date };
type Rank = (description: string, candidates: Description[]) => Promise<Score[]>;

export function createMatchingProvider(origin: string, token: string): Rank {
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

async function ownOpenLost(client: PoolClient, accountId: string, postId: string) {
  const { rows } = await client.query<{ description: string }>(`
    SELECT description FROM public.posts
    WHERE post_id = $1 AND author_account_id = $2 AND type = 'lost'
      AND status = 'open' AND visibility = 'visible'
  `, [postId, accountId]);
  return rows[0];
}

export async function registerMatchSuggestions(app: FastifyInstance, identity: IdentityService,
  rank: Rank | undefined, minScore: number) {
  app.get<{ Params: { postId: string } }>(`${api}/me/posts/:postId/match-suggestions`, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { postId } = request.params;
    if (invalidPathParameter(request.params)) return problem(reply, 400);
    const token = bearer(request.headers.authorization);
    try {
      const source = await identity.withSession(token, false, async (client, account) => {
        const lost = await ownOpenLost(client, account.account_id, postId);
        if (!lost || !rank) return { lost, candidates: [] };
        const { rows } = await client.query<Description>(`
          SELECT post_id AS "postId", description FROM public.posts
          WHERE ${publicCondition} ORDER BY published_at DESC, post_id DESC LIMIT $1
        `, [galleryLimit + 1]);
        return { lost, candidates: rows };
      });
      if (source.status !== 'allowed') return sessionProblem(reply, source.status);
      const { lost, candidates } = source.value;
      if (!lost) return problem(reply, 404);
      if (!rank || candidates.length > galleryLimit) return problem(reply, 503);
      if (candidates.length === 0) return { items: [] };

      const snapshots = new Map(candidates.map(candidate => [candidate.postId, candidate.description]));
      const scores = await rank(maskText(lost.description), candidates.map(candidate => ({
        postId: candidate.postId, description: maskText(candidate.description),
      })));
      const seen = new Set<string>();
      if (scores.length !== candidates.length || scores.some(item => {
        if (!item || !snapshots.has(item.candidatePostId) || seen.has(item.candidatePostId)
          || !Number.isFinite(item.score) || item.score < -1 || item.score > 1) return true;
        seen.add(item.candidatePostId);
        return false;
      })) throw new Error('Invalid candidate score set');

      const refreshed = await identity.withSession(token, false, async (client, account) => {
        const current = await ownOpenLost(client, account.account_id, postId);
        if (!current) return { status: 404 } as const;
        if (current.description !== lost.description) return { status: 409 } as const;
        const { rows } = await client.query<FoundPost>(`
          SELECT post_id AS "postId", title, description, area_id AS "areaId", occurred_at AS "occurredAt"
          FROM public.posts WHERE ${publicCondition} AND post_id = ANY($1::text[])
        `, [scores.filter(item => item.score >= minScore).map(item => item.candidatePostId)]);
        const foundById = new Map(rows.map(row => [row.postId, row]));
        const items = scores
          .filter(item => item.score >= minScore)
          .sort((left, right) => right.score - left.score || (left.candidatePostId < right.candidatePostId ? -1 : 1))
          .flatMap(item => {
            const found = foundById.get(item.candidatePostId);
            if (!found || found.description !== snapshots.get(item.candidatePostId)) return [];
            const { title, description, areaId, occurredAt } = found;
            return [{ ...item, title, description, areaId, occurredAt }];
          }).slice(0, suggestionLimit);
        return { items };
      });
      if (refreshed.status !== 'allowed') return sessionProblem(reply, refreshed.status);
      if ('status' in refreshed.value) return problem(reply, refreshed.value.status!);
      return refreshed.value;
    } catch {
      request.log.warn('Match suggestions did not complete');
      return problem(reply, 503);
    }
  });
}
