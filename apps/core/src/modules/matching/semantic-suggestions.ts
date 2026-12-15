import type { PoolClient } from 'pg';
import { documentCategoryIds } from '@lost-found/post-rules/categories';
import { foundPublicDescription, maskText } from '@lost-found/post-rules/text';
import { OperationError } from '../../shared/operation-error.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { eligibleFound, ownOpenLost, snapshotColumns, type Snapshot } from './suggestion-posts.js';
import type { SemanticRank } from './siglip.js';
import { contextualScore, readMatchingImages, type MatchingContext, type MatchingStorage } from './matching-context.js';

const candidateLimit = 200;
const suggestionLimit = 5;
export type SemanticMatcher = { rank: SemanticRank; minScore: number };
type RankedCandidates = { snapshots: Map<string, Snapshot>; scores: Awaited<ReturnType<SemanticRank>> };
type FoundSnapshot = Snapshot & { privateNote: string | null };
const foundSnapshotColumns = snapshotColumns + ', private_note AS "privateNote"';
const validScore = (value: number) => Number.isFinite(value) && value >= -1 && value <= 1;

export async function readSemanticCandidates(client: PoolClient, accountId: string, lost: Snapshot) {
  const { rows } = await client.query<FoundSnapshot>(`SELECT ${foundSnapshotColumns} FROM public.posts p
    WHERE ${eligibleFound('$4')} AND NOT (category_id=ANY($1::text[]))
    ORDER BY (category_id=$2 AND $2 NOT IN ('uncategorized', 'other')) DESC, published_at DESC, post_id DESC
    LIMIT $3`, [documentCategoryIds, lost.categoryId, candidateLimit, accountId]);
  return rows;
}

function foundSnapshot({ privateNote, ...post }: FoundSnapshot): Snapshot {
  return { ...post, description: privateNote?.trim() || foundPublicDescription(post.description) };
}

export async function rankCandidates({ rank, minScore }: SemanticMatcher, lost: Snapshot,
  candidates: FoundSnapshot[], context: MatchingContext, storage?: MatchingStorage): Promise<RankedCandidates> {
  const matchingPosts = candidates.map(foundSnapshot);
  const images = await readMatchingImages(context, storage);
  const input = (post: Snapshot) => {
    const row = context.get(post.postId);
    if (!row) throw new Error('Missing matching context');
    return {
      title: maskText(post.title),
      description: maskText(post.description) || maskText(post.title),
      imageBase64: images.get(post.postId),
      latitude: row.latitude, longitude: row.longitude, radiusM: row.radius,
      occurredAt: row.occurredAt, occurredUntil: row.occurredUntil,
    };
  };
  const scores = await rank(input(lost), matchingPosts.map(candidate => ({
    postId: candidate.postId, ...input(candidate),
  })));
  const snapshots = new Map(matchingPosts.map(candidate => [candidate.postId, candidate]));
  const seen = new Set<string>();
  if (scores.length !== candidates.length) throw new Error('Invalid candidate score set');
  for (const item of scores) {
    if (!item || !snapshots.has(item.candidatePostId) || seen.has(item.candidatePostId)
      || !validScore(item.score) || !validScore(item.textScore)
      || ![item.titleScore, item.imagePairScore, item.crossModalScore].every(value => value === null || validScore(value))) {
      throw new Error('Invalid candidate score set');
    }
    seen.add(item.candidatePostId);
  }
  const ranked = scores.flatMap(item => {
    const score = contextualScore(item, context.get(lost.postId), context.get(item.candidatePostId));
    return score !== undefined && score >= minScore ? [{ ...item, score }] : [];
  })
    .sort((a, b) => b.score - a.score || a.candidatePostId.localeCompare(b.candidatePostId));
  return { snapshots, scores: ranked };
}

function sameSnapshot(a: Snapshot, b: Snapshot) {
  return a.categoryId === b.categoryId && a.title === b.title && a.description === b.description;
}

export async function readRankedSuggestions(client: PoolClient, accountId: string, lost: Snapshot, ranked: RankedCandidates) {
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
  }).slice(0, suggestionLimit);
}
