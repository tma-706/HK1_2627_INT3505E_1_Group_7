import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { documentCategoryIds, isDocumentCategory } from '@lost-found/post-rules/categories';
import { maskText } from '@lost-found/post-rules/text';
import type { IdentityService } from '../identity/service.js';
import { api } from '../http.js';
import { OperationError } from '../operation-error.js';
import { sessionHandler, withRequestSession } from '../session-http.js';
import { documentActor } from '../documents/reviews.js';
import type { SemanticRank } from './siglip.js';

const openFound = "type='found' AND status='open' AND visibility='visible'";
const semanticLimit = 200;
const suggestionLimit = 5;

type Snapshot = { postId: string; categoryId: string; title: string; description: string };
const snapshotColumns = 'post_id AS "postId", category_id AS "categoryId", title, description';
const sameSnapshot = (a: Snapshot, b: Snapshot) =>
  a.categoryId === b.categoryId && a.title === b.title && a.description === b.description;

async function ownOpenLost(client: PoolClient, accountId: string, postId: string) {
  const { rows: [post] } = await client.query<Snapshot>(`SELECT ${snapshotColumns} FROM public.posts
    WHERE post_id=$1 AND author_account_id=$2 AND type='lost' AND status='open' AND visibility='visible'`, [postId, accountId]);
  if (!post) throw new OperationError(404);
  return post;
}

type DocumentState = 'disabled' | 'processing' | 'failed' | 'ready' | 'insufficientData';
type DocumentItem = { postId: string; title: string; score: number; evidenceLevel: 'weak' | 'moderate' | 'strong';
  matchedFields: string[]; conflictingFields: string[] };

async function documentSuggestions(client: PoolClient, accountId: string, postId: string, enabled: boolean) {
  const view = (state: DocumentState, items: DocumentItem[] = []) => ({ strategy: 'document_fuzzy' as const, state, items });
  if (!enabled) return view('disabled');
  await documentActor(client, accountId);
  const { rows: [delivery] } = await client.query<{ delivery_status: string; state: 'ready' | 'insufficientData' | null }>(`
    SELECT o.delivery_status,p.state FROM public.post_drafts d
    JOIN public.document_match_delivery o ON o.post_id=d.published_post_id AND o.revision=d.revision
    LEFT JOIN public.document_post_profiles p ON p.post_id=o.post_id AND p.revision=o.revision
    WHERE d.published_post_id=$1 AND o.author_account_id=$2`, [postId, accountId]);
  if (!delivery) return view('insufficientData');
  if (delivery.delivery_status === 'failed') return view('failed');
  if (delivery.delivery_status !== 'completed') return view('processing');
  if (delivery.state !== 'ready') return view('insufficientData');

  const { rows } = await client.query<DocumentItem>(`SELECT m.found_post_id AS "postId", p.title, m.score,
      m.evidence_level AS "evidenceLevel", m.matched_fields AS "matchedFields", m.conflicting_fields AS "conflictingFields"
    FROM public.document_match_suggestions m
    JOIN public.posts p ON p.post_id=m.found_post_id
    JOIN public.posts lost ON lost.post_id=m.lost_post_id
    JOIN public.post_drafts fd ON fd.published_post_id=p.post_id AND fd.revision=m.found_revision
    JOIN public.post_drafts ld ON ld.published_post_id=lost.post_id AND ld.revision=m.lost_revision
    WHERE m.lost_post_id=$1 AND p.type='found' AND p.status='open' AND p.visibility='visible'
      AND lost.status='open' AND lost.visibility='visible'
    ORDER BY CASE m.evidence_level WHEN 'strong' THEN 0 WHEN 'moderate' THEN 1 ELSE 2 END,m.score DESC,m.found_post_id
    LIMIT 10`, [postId]);
  return view('ready', rows);
}

const semanticView = (state: 'disabled' | 'ready', items: { postId: string; title: string; score: number }[] = []) =>
  ({ strategy: 'semantic' as const, state, items });

type Prepared = { view: Awaited<ReturnType<typeof documentSuggestions>> | ReturnType<typeof semanticView> }
  | { lost: Snapshot; candidates: Snapshot[] };

export async function registerMatchingRoutes(app: FastifyInstance, identity: IdentityService, documentEnabled: boolean,
  semantic?: { rank: SemanticRank; minScore: number }) {
  app.get(`${api}/me/posts/:postId/match-suggestions`, sessionHandler<Prepared>(identity, false, async (request, { client, accountId }) => {
    const { postId } = request.params as { postId: string };
    const lost = await ownOpenLost(client, accountId, postId);
    if (isDocumentCategory(lost.categoryId)) {
      return { body: { view: await documentSuggestions(client, accountId, postId, documentEnabled) } };
    }
    if (!semantic) return { body: { view: semanticView('disabled') } };
    const { rows: candidates } = await client.query<Snapshot>(`SELECT ${snapshotColumns} FROM public.posts
      WHERE ${openFound} AND NOT (category_id=ANY($1::text[]))
      ORDER BY (category_id=$2 AND $2 NOT IN ('uncategorized', 'other')) DESC, published_at DESC, post_id DESC
      LIMIT $3`, [documentCategoryIds, lost.categoryId, semanticLimit]);
    return { body: { lost, candidates } };
  }, async (request, prepared) => {
    if ('view' in prepared) return { body: prepared.view };
    const { rank, minScore } = semantic!;
    const { lost, candidates } = prepared;
    if (!candidates.length) return { body: semanticView('ready') };
    // Current Found forms supply a generic description, so the public title is also an input.
    const scores = await rank(maskText(lost.description), candidates.map(candidate => ({
      postId: candidate.postId, description: maskText(candidate.title + '\n' + candidate.description),
    })));
    const snapshots = new Map(candidates.map(candidate => [candidate.postId, candidate]));
    const seen = new Set<string>();
    if (scores.length !== candidates.length || scores.some(item => {
      if (!item || !snapshots.has(item.candidatePostId) || seen.has(item.candidatePostId)
        || !Number.isFinite(item.score) || item.score < -1 || item.score > 1) return true;
      seen.add(item.candidatePostId);
      return false;
    })) throw new Error('Invalid candidate score set');

    const ranked = scores.filter(item => item.score >= minScore)
      .sort((a, b) => b.score - a.score || a.candidatePostId.localeCompare(b.candidatePostId));
    const items = await withRequestSession(identity, request, false, async (_request, { client, accountId }) => {
      const current = await ownOpenLost(client, accountId, lost.postId);
      if (!sameSnapshot(current, lost)) throw new OperationError(409);
      const { rows } = await client.query<Snapshot>(`SELECT ${snapshotColumns} FROM public.posts
        WHERE ${openFound} AND post_id=ANY($1::text[]) AND NOT (category_id=ANY($2::text[]))`,
      [ranked.map(item => item.candidatePostId), documentCategoryIds]);
      const visible = new Map(rows.map(row => [row.postId, row]));
      return ranked.flatMap(({ candidatePostId, score }) => {
        const post = visible.get(candidatePostId);
        return post && sameSnapshot(post, snapshots.get(candidatePostId)!) ? [{ postId: post.postId, title: post.title, score }] : [];
      }).slice(0, suggestionLimit);
    });
    return { body: semanticView('ready', items) };
  }));
}
