import type { FastifyInstance } from 'fastify';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { sessionHandler, withRequestSession } from '../../shared/http/session-http.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { documentSuggestions } from './document-suggestions.js';
import { rankCandidates, readRankedSuggestions, readSemanticCandidates, semanticView, type SemanticMatcher } from './semantic-suggestions.js';
import { ownOpenLost, type Snapshot } from './suggestion-posts.js';
import { readMatchingContext, type MatchingContext, type MatchingStorage } from './matching-context.js';
import { OperationError } from '../../shared/operation-error.js';

type Prepared = { view: Awaited<ReturnType<typeof documentSuggestions>> | ReturnType<typeof semanticView> }
  | { lost: Snapshot; candidates: Awaited<ReturnType<typeof readSemanticCandidates>>; semantic: SemanticMatcher; context?: MatchingContext };

export async function registerMatchingRoutes(app: FastifyInstance, identity: SessionAccess, documentEnabled: boolean,
  semantic?: SemanticMatcher, storage?: MatchingStorage) {
  app.get(`${api}/me/posts/:postId/match-suggestions`, sessionHandler<Prepared>(identity, false, async (request, { client, accountId }) => {
    const { postId } = request.params as { postId: string };
    const lost = await ownOpenLost(client, accountId, postId);
    if (isDocumentCategory(lost.categoryId)) {
      return { body: { view: await documentSuggestions(client, accountId, postId, documentEnabled) } };
    }
    if (!semantic) return { body: { view: semanticView('disabled') } };
    await setFoundPostViewer(client, accountId);
    const candidates = await readSemanticCandidates(client, accountId, lost);
    const context = semantic.rankContextual && candidates.length
      ? await readMatchingContext(client, accountId, lost.postId, candidates.map(post => post.postId), Boolean(storage))
      : undefined;
    return { body: { lost, candidates, semantic, context } };
  }, async (request, prepared) => {
    if ('view' in prepared) return { body: prepared.view };
    const { lost, candidates, semantic, context } = prepared;
    if (!candidates.length) return { body: semanticView('ready') };
    const ranked = await rankCandidates(semantic, lost, candidates, context, storage);
    const items = await withRequestSession(identity, request, false, async (_request, { client, accountId }) => {
      if (context) {
        const current = await readMatchingContext(client, accountId, lost.postId, candidates.map(post => post.postId), Boolean(storage));
        for (const [postId, snapshot] of context) {
          const row = current.get(postId);
          if (row && JSON.stringify(row) !== JSON.stringify(snapshot)) throw new OperationError(409);
          if (!row && snapshot.photoKey) throw new OperationError(409);
        }
      }
      return readRankedSuggestions(client, accountId, lost, ranked, context ? 10 : undefined);
    });
    return { body: semanticView('ready', items) };
  }));
}
