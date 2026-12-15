import type { PoolClient } from 'pg';
import { documentCategoryIds } from '@lost-found/post-rules/categories';
import { foundPublicDescription, maskText } from '@lost-found/post-rules/text';
import { OperationError } from '../../shared/operation-error.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { eligibleFound, ownOpenLost, snapshotColumns, type Snapshot } from './suggestion-posts.js';
import type { ContextualRank, SemanticRank } from './siglip.js';
import { contextualScore, readMatchingImages, type MatchingContext, type MatchingStorage } from './matching-context.js';

const candidateLimit = 200;
const suggestionLimit = 5;
export type SemanticMatcher = { rank: SemanticRank; rankContextual?: ContextualRank; minScore: number };
type SemanticItem = { postId: string; title: string; score: number };
type RankedCandidates = { snapshots: Map<string, Snapshot>; scores: Awaited<ReturnType<SemanticRank>> };
type FoundSnapshot = Snapshot & { privateNote: string | null };
const foundSnapshotColumns = snapshotColumns + ', private_note AS "privateNote"';

export const semanticView = (state: 'disabled' | 'ready', items: SemanticItem[] = []) =>
  ({ strategy: 'semantic' as const, state, items });

export async function readSemanticCandidates(client: PoolClient, accountId: string, lost: Snapshot) {
  const { rows } = await client.query<FoundSnapshot>(`SELECT ${foundSnapshotColumns} FROM public.posts p
    WHERE ${eligibleFound('$4')} AND NOT (category_id=ANY($1::text[]))
    ORDER BY (category_id=$2 AND $2 NOT IN ('uncategorized', 'other')) DESC, published_at DESC, post_id DESC
    LIMIT $3`, [documentCategoryIds, lost.categoryId, candidateLimit, accountId]);
  return rows;
}

function matchingText(title: string, description: string) {
  return maskText([title, description].filter(Boolean).join('\n'));
}

function foundSnapshot({ privateNote, ...post }: FoundSnapshot): Snapshot {
  return { ...post, description: privateNote?.trim() || foundPublicDescription(post.description) };
}

export async function rankCandidates({ rank, rankContextual, minScore }: SemanticMatcher, lost: Snapshot,
  candidates: FoundSnapshot[], context?: MatchingContext, storage?: MatchingStorage): Promise<RankedCandidates> {
  const matchingPosts = candidates.map(foundSnapshot);
  let scores: RankedCandidates['scores'];
  if (rankContextual && context) {
    const images = await readMatchingImages(context, storage);
    const input = (post: Snapshot) => ({
      title: maskText(post.title),
      description: maskText(post.description) || maskText(post.title),
      imageBase64: images.get(post.postId),
    });
    scores = await rankContextual(input(lost), matchingPosts.map(candidate => ({
      postId: candidate.postId, ...input(candidate),
    })));
  } else {
    scores = await rank(matchingText(lost.title, lost.description), matchingPosts.map(candidate => ({
      postId: candidate.postId, description: matchingText(candidate.title, candidate.description),
    })));
  }
  const snapshots = new Map(matchingPosts.map(candidate => [candidate.postId, candidate]));
  const seen = new Set<string>();
  if (scores.length !== candidates.length) throw new Error('Invalid candidate score set');
  for (const item of scores) {
    if (!item || !snapshots.has(item.candidatePostId) || seen.has(item.candidatePostId)
      || !Number.isFinite(item.score) || item.score < -1 || item.score > 1) throw new Error('Invalid candidate score set');
    seen.add(item.candidatePostId);
  }
  const ranked = (rankContextual && context ? scores.map(item => ({
    ...item, score: contextualScore(item.score, context.get(lost.postId), context.get(item.candidatePostId)),
  })) : scores.filter(item => item.score >= minScore))
    .sort((a, b) => b.score - a.score || a.candidatePostId.localeCompare(b.candidatePostId));
  return { snapshots, scores: ranked };
}

function sameSnapshot(a: Snapshot, b: Snapshot) {
  return a.categoryId === b.categoryId && a.title === b.title && a.description === b.description;
}

export async function readRankedSuggestions(client: PoolClient, accountId: string, lost: Snapshot, ranked: RankedCandidates,
  limit = suggestionLimit) {
  const current = await ownOpenLost(client, accountId, lost.postId);
  if (!sameSnapshot(current, lost)) throw new OperationError(409);
  await setFoundPostViewer(client, accountId);
  const { rows } = await client.query<FoundSnapshot>(`SELECT ${foundSnapshotColumns} FROM public.posts p
    WHERE ${eligibleFound('$3')} AND post_id=ANY($1::text[]) AND NOT (category_id=ANY($2::text[]))`,
  [ranked.scores.map(item => item.candidatePostId), documentCategoryIds, accountId]);
  const visible = new Map(rows.map(foundSnapshot).map(row => [row.postId, row]));
  return ranked.scores.flatMap(({ candidatePostId, score }) => {
    const post = visible.get(candidatePostId);
    const snapshot = ranked.snapshots.get(candidatePostId);
    return post && snapshot && sameSnapshot(post, snapshot) ? [{ postId: post.postId, title: post.title, score }] : [];
  }).slice(0, limit);
}
