import { randomUUID } from 'node:crypto';
import { documentCategoryIds } from '@lost-found/post-rules/categories';
import type { Pool } from 'pg';
import { transaction } from '../../shared/transaction.js';
import { OperationError } from '../../shared/operation-error.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { lostDeadline } from '../posts/lost-expiry.js';
import { rankCandidates, readRankedSuggestions, readSemanticCandidates, type SemanticMatcher } from './semantic-suggestions.js';
import { readMatchingContext, type MatchingStorage } from './matching-context.js';
import { snapshotColumns, type Snapshot } from './suggestion-posts.js';

type Lost = Snapshot & { accountId: string };
type Job = { event_id: string; post_id: string; attempts: number; after_lost_id: string | null };
class LeaseLost extends Error {}

export function createSemanticWorker(db: Pool, matcher: SemanticMatcher, storage?: MatchingStorage) {
  return async () => {
    const lease = randomUUID();
    const { rows: [job] } = await db.query<Job>(`
      WITH due AS (
        SELECT o.event_id FROM public.post_match_outbox o JOIN public.posts p USING (post_id)
        WHERE o.delivery_status IN ('queued','processing') AND o.next_attempt_at <= now()
          AND (o.lease_until IS NULL OR o.lease_until <= now())
          AND NOT (p.category_id=ANY($2::text[]))
        ORDER BY o.next_attempt_at, o.event_id LIMIT 1 FOR UPDATE OF o SKIP LOCKED
      )
      UPDATE public.post_match_outbox o SET delivery_status='processing', lease_id=$1,
        lease_until=now() + interval '120 seconds', attempts=attempts+1
      FROM due WHERE o.event_id=due.event_id RETURNING o.event_id,o.post_id,o.attempts,o.after_lost_id`,
    [lease, documentCategoryIds]);
    if (!job) return 'idle';
    const key = [job.event_id, lease];

    try {
      if (job.attempts > 4) throw new Error('Attempts exhausted');
      const { rows: [source] } = await db.query<{ type: 'lost' | 'found' }>(`
        SELECT type FROM public.posts p WHERE p.post_id=$1 AND p.status='open' AND p.visibility='visible'
          AND (p.type='found' OR ${lostDeadline('p')} > statement_timestamp())`, [job.post_id]);
      const { rows: targets } = source ? await db.query<Lost>(`
        SELECT ${snapshotColumns}, p.author_account_id AS "accountId" FROM public.posts p
        WHERE p.type='lost' AND p.status='open' AND p.visibility='visible' AND p.author_account_id IS NOT NULL
          AND ${lostDeadline('p')} > statement_timestamp()
          AND NOT (p.category_id=ANY($1::text[]))
          AND (CASE WHEN $2='lost' THEN p.post_id=$3 ELSE p.post_id > $4 COLLATE "C" END)
        ORDER BY p.post_id LIMIT 8`, [documentCategoryIds, source.type, job.post_id, job.after_lost_id ?? ''])
        : { rows: [] };

      for (const lost of targets) {
        const prepared = await transaction(db, async client => {
          await setFoundPostViewer(client, lost.accountId);
          const candidates = await readSemanticCandidates(client, lost.accountId, lost);
          const ids = candidates.map(post => post.postId);
          if (!ids.length || (source.type === 'found' && !ids.includes(job.post_id))) return;
          const context = await readMatchingContext(client, lost.accountId, lost.postId, ids, Boolean(storage));
          if (!context.has(lost.postId)) return;
          const visible = candidates.filter(post => context.has(post.postId));
          if (!visible.length || !context.has(job.post_id)) return;
          return { candidates: visible, context };
        });
        const ranked = prepared && await rankCandidates(matcher, lost, prepared.candidates, prepared.context, storage);
        await transaction(db, async client => {
          const progress = await client.query(`
            UPDATE public.post_match_outbox SET after_lost_id=$3, attempts=0,
              lease_until=clock_timestamp() + interval '120 seconds'
            WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp()`, [...key, lost.postId]);
          if (!progress.rowCount) throw new LeaseLost();
          if (!prepared || !ranked) return;
          const current = await readMatchingContext(client, lost.accountId, lost.postId,
            ranked.scores.map(item => item.candidatePostId), Boolean(storage));
          const unchanged = (id: string) => JSON.stringify(current.get(id)) === JSON.stringify(prepared.context.get(id));
          if (!unchanged(lost.postId)) return;
          ranked.scores = ranked.scores.filter(item => unchanged(item.candidatePostId));
          const items = await readRankedSuggestions(client, lost.accountId, lost, ranked).catch(error => {
            if (error instanceof OperationError && (error.status === 404 || error.status === 409)) return [];
            throw error;
          });
          const foundIds = items.filter(item => source.type === 'lost' || item.postId === job.post_id)
            .map(item => item.postId);
          if (foundIds.length) await client.query(`SELECT public.notify_match_suggestion($1, item)
            FROM unnest($2::text[]) item ORDER BY item COLLATE "C"`, [lost.postId, foundIds]);
        });
      }

      const state = !source ? 'skipped' : targets.length === 8 ? 'queued' : 'completed';
      const result = await db.query(`
        UPDATE public.post_match_outbox SET delivery_status=$3,lease_id=NULL,lease_until=NULL,next_attempt_at=now()
        WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp()`, [...key, state]);
      return result.rowCount ? state : 'stale';
    } catch (error) {
      if (error instanceof LeaseLost) return 'stale';
      const result = await db.query(`
        UPDATE public.post_match_outbox
        SET delivery_status=CASE WHEN attempts >= 4 THEN 'failed' ELSE 'queued' END,
          lease_id=NULL,lease_until=NULL,next_attempt_at=now()+power(2, greatest(attempts,1)) * interval '1 second'
        WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp() RETURNING delivery_status`, key);
      return result.rows[0]?.delivery_status ?? 'stale';
    }
  };
}
