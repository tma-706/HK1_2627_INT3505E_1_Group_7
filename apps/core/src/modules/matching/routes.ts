import type { FastifyInstance } from 'fastify';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { sessionHandler, withRequestSession } from '../../shared/http/session-http.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { documentSuggestions } from './document-suggestions.js';
import { rankCandidates, readRankedSuggestions, readSemanticCandidates, semanticView, type SemanticMatcher } from './semantic-suggestions.js';
import { ownOpenLost, type Snapshot } from './suggestion-posts.js';

type Prepared = { view: Awaited<ReturnType<typeof documentSuggestions>> | ReturnType<typeof semanticView> }
  | { lost: Snapshot; candidates: Awaited<ReturnType<typeof readSemanticCandidates>>; semantic: SemanticMatcher };

export async function registerMatchingRoutes(app: FastifyInstance, identity: SessionAccess, documentEnabled: boolean,
  semantic?: SemanticMatcher) {
  app.get(`${api}/me/posts/:postId/match-suggestions`, sessionHandler<Prepared>(identity, false, async (request, { client, accountId }) => {
    const { postId } = request.params as { postId: string };
    const lost = await ownOpenLost(client, accountId, postId);
    if (isDocumentCategory(lost.categoryId)) {
      return { body: { view: await documentSuggestions(client, accountId, postId, documentEnabled) } };
    }
    if (!semantic) return { body: { view: semanticView('disabled') } };
    await setFoundPostViewer(client, accountId);
    const candidates = await readSemanticCandidates(client, accountId, lost);
    return { body: { lost, candidates, semantic } };
  }, async (request, prepared) => {
    if ('view' in prepared) return { body: prepared.view };
    const { lost, candidates, semantic } = prepared;
    if (!candidates.length) return { body: semanticView('ready') };
    const ranked = await rankCandidates(semantic, lost, candidates);
    const items = await withRequestSession(identity, request, false, (_request, context) =>
      readRankedSuggestions(context.client, context.accountId, lost, ranked));
    return { body: semanticView('ready', items) };
  }));
}
