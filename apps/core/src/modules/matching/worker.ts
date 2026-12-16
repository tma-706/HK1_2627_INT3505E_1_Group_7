import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import { transaction } from '../../shared/transaction.js';
import { reportDocumentFailure, type DocumentLogger, type DocumentStep } from '../documents/diagnostics.js';
import type { DocumentMatcher, MatchPost, MatchResult, Profile, OcrDocument } from '../documents/providers.js';

type Source = { post_id: string; type: 'lost' | 'found'; category_id: string; title: string;
  description: string; author_account_id: string; revision: number; document_details: Record<string, string> };
type Candidate = Source & { profiles_private: Profile[] };
type Pair = MatchResult & { lost: Source; found: Source };
const asPost = (p: Candidate): MatchPost => ({
  postId: p.post_id, type: p.type, categoryId: p.category_id,
  profiles: p.profiles_private.map(profile => ({
    fields: profile.fields,
    categoryId: typeof profile.categoryId === 'string' ? profile.categoryId : p.category_id,
    uncertain: profile.uncertain === true, inputConflicts: profile.inputConflicts ?? [],
    ...(profile.uncertainFields !== undefined && { uncertainFields: profile.uncertainFields }),
    ...(profile.uncertaintyUnknown !== undefined && { uncertaintyUnknown: profile.uncertaintyUnknown }),
  })),
});

class LeaseLost extends Error {}

export function createMatchingWorker(db: Pool, provider: DocumentMatcher, logger?: DocumentLogger) {
  return async () => {
    const lease = randomUUID();
    let step: DocumentStep = 'claim_job';
    let event: { event_id: string; post_id: string; revision: number; attempts: number } | undefined;
    try {
      ({ rows: [event] } = await db.query<NonNullable<typeof event>>(`
      WITH due AS (
        SELECT o.event_id FROM public.post_match_outbox o
        JOIN public.document_matching_sources s ON s.post_id=o.post_id AND s.revision=o.revision
        WHERE o.delivery_status IN ('queued','processing') AND o.next_attempt_at <= now()
          AND (o.lease_until IS NULL OR o.lease_until <= now())
        ORDER BY o.next_attempt_at, o.event_id LIMIT 1 FOR UPDATE OF o SKIP LOCKED
      )
      UPDATE public.post_match_outbox o SET delivery_status='processing', lease_id=$1,
        lease_until=now() + interval '120 seconds', attempts=attempts + 1
      FROM due WHERE o.event_id=due.event_id RETURNING o.event_id,o.post_id,o.revision,o.attempts`, [lease]));
    } catch (error) {
      reportDocumentFailure(logger, { worker: 'matching', step }, error);
      throw error;
    }
    if (!event) return 'idle';
    const job = [event.event_id, lease];

    async function renew(client: Pool | PoolClient = db) {
      const previousStep = step;
      step = 'renew_lease';
      const result = await client.query(`UPDATE public.post_match_outbox SET lease_until=clock_timestamp() + interval '120 seconds'
        WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp()`, job);
      if (!result.rowCount) throw new LeaseLost();
      step = previousStep;
    }

    // Hold the job row lock through each short write transaction. Inference runs outside it.
    async function withLease(operation: (client: PoolClient) => Promise<void>) {
      await transaction(db, async client => {
        await renew(client);
        await operation(client);
      });
    }

    async function finish(client: PoolClient) {
      step = 'complete_job';
      const result = await client.query(`UPDATE public.post_match_outbox SET delivery_status='completed',lease_id=NULL,lease_until=NULL
        WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp()`, job);
      if (!result.rowCount) throw new LeaseLost();
    }

    try {
      if (event.attempts > 4) throw new Error('Attempts exhausted');
      step = 'load_source';
      const { rows: [source] } = await db.query<Source>(
        'SELECT * FROM public.document_matching_sources WHERE post_id=$1 AND revision=$2', [event.post_id, event.revision]);
      if (!source) {
        await withLease(finish);
        return 'skipped';
      }

      step = 'load_ocr';
      const { rows } = await db.query<{ image_id: string; documents: OcrDocument[] }>(
        'SELECT image_id,documents FROM public.document_published_ocr WHERE post_id=$1 ORDER BY image_id', [source.post_id]);
      step = 'create_profiles';
      const built = await provider.profiles({
        categoryId: source.category_id, title: source.title, description: source.description, documentDetails: source.document_details,
        documents: rows.flatMap(row => (row.documents ?? []).map(document => ({
          id: row.image_id + ':' + document.id, imageId: row.image_id,
          full_text: document.full_text, latin_full_text: document.latin_full_text, uncertain: document.uncertain,
          ...(document.uncertain_texts !== undefined && { uncertain_texts: document.uncertain_texts }),
        }))),
      });
      step = 'persist_profiles';
      await withLease(async client => {
        await client.query(`INSERT INTO public.document_post_profiles
          (post_id,account_id,revision,category_id,post_type,profiles_private,state)
          SELECT post_id,author_account_id,revision,category_id,type,$3,$4
          FROM public.document_matching_sources WHERE post_id=$1 AND revision=$2
          ON CONFLICT (post_id) DO UPDATE SET revision=EXCLUDED.revision,category_id=EXCLUDED.category_id,
            profiles_private=EXCLUDED.profiles_private,state=EXCLUDED.state,updated_at=now()
          WHERE document_post_profiles.revision <= EXCLUDED.revision`,
        [source.post_id, source.revision, JSON.stringify(built.profiles), built.state]);
      });

      const query = asPost({ ...source, profiles_private: built.profiles });
      const categories = [...new Set([source.category_id, ...built.profiles.map(p => p.categoryId)
        .filter((value): value is string => typeof value === 'string' && isDocumentCategory(value))])];
      const evaluated: { post_id: string; revision: number }[] = [];
      const pairs: Pair[] = [];
      let after = '';
      for (;;) {
        await renew();
        step = 'load_candidates';
        const { rows: candidates } = await db.query<Candidate>(`SELECT s.*, p.profiles_private
          FROM public.document_post_profiles p JOIN public.document_matching_sources s USING (post_id)
          WHERE s.type <> $1 AND s.post_id > $2 COLLATE "C" AND p.revision=s.revision
            AND ('document_other' = ANY($3::text[]) OR s.category_id = ANY($3::text[]) OR s.category_id = 'document_other'
              OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.profiles_private) f WHERE f->>'categoryId' = ANY($3::text[])))
          ORDER BY s.post_id COLLATE "C" LIMIT 50`, [source.type, after, categories]);
        if (!candidates.length) break;
        const byId = new Map(candidates.map(candidate => [candidate.post_id, candidate]));
        step = 'rank_candidates';
        const ranked = await provider.rank(query, candidates.map(asPost), () => renew());
        evaluated.push(...candidates.map(({ post_id, revision }) => ({ post_id, revision })));
        for (const match of ranked.items) {
          const other = byId.get(match.otherPostId);
          if (!other) throw new Error('Unexpected candidate');
          pairs.push({ ...match, lost: source.type === 'lost' ? source : other, found: source.type === 'found' ? source : other });
        }
        after = candidates[candidates.length - 1].post_id;
      }

      step = 'write_matches';
      await withLease(async client => {
        // Replace only pairs evaluated by this job. An opposite-side job may have seen a newly indexed candidate.
        await client.query(`DELETE FROM public.document_match_suggestions m
          USING public.document_matching_sources s, jsonb_to_recordset($3::jsonb) AS candidate(post_id text, revision integer)
          WHERE s.post_id=$1 AND s.revision=$2
            AND (s.type='lost' AND m.lost_post_id=s.post_id AND m.lost_revision=s.revision
                AND m.found_post_id=candidate.post_id AND m.found_revision=candidate.revision
              OR s.type='found' AND m.found_post_id=s.post_id AND m.found_revision=s.revision
                AND m.lost_post_id=candidate.post_id AND m.lost_revision=candidate.revision)`,
        [source.post_id, source.revision, JSON.stringify(evaluated)]);
        const records = pairs.map(pair => ({
          lost_id: pair.lost.post_id, found_id: pair.found.post_id,
          lost_revision: pair.lost.revision, found_revision: pair.found.revision,
          score: pair.score, evidence_level: pair.evidenceLevel, matched_fields: pair.matchedFields,
          conflicting_fields: pair.conflictingFields, matcher_version: pair.matcherVersion,
        }));
        if (records.length) {
          await client.query(`INSERT INTO public.document_match_suggestions
            (lost_post_id,found_post_id,lost_account_id,lost_revision,found_revision,score,evidence_level,
             matched_fields,conflicting_fields,matcher_version)
            SELECT x.lost_id,x.found_id,l.author_account_id,x.lost_revision,x.found_revision,x.score,x.evidence_level,
              x.matched_fields,x.conflicting_fields,x.matcher_version
            FROM jsonb_to_recordset($1::jsonb) AS x(lost_id text,found_id text,lost_revision integer,found_revision integer,
              score double precision,evidence_level text,matched_fields text[],conflicting_fields text[],matcher_version text)
            JOIN public.document_matching_sources l ON l.post_id=x.lost_id AND l.revision=x.lost_revision
            JOIN public.document_matching_sources f ON f.post_id=x.found_id AND f.revision=x.found_revision
            ON CONFLICT (lost_post_id,found_post_id) DO UPDATE SET lost_revision=EXCLUDED.lost_revision,
              found_revision=EXCLUDED.found_revision,score=EXCLUDED.score,evidence_level=EXCLUDED.evidence_level,
              matched_fields=EXCLUDED.matched_fields,conflicting_fields=EXCLUDED.conflicting_fields,
              matcher_version=EXCLUDED.matcher_version,updated_at=now()
            WHERE document_match_suggestions.lost_revision <= EXCLUDED.lost_revision
              AND document_match_suggestions.found_revision <= EXCLUDED.found_revision`, [JSON.stringify(records)]);
          step = 'notify_matches';
          await client.query(`SELECT public.notify_match_suggestion(m.lost_post_id, m.found_post_id)
            FROM public.document_match_suggestions m
            JOIN jsonb_to_recordset($1::jsonb) AS x(lost_id text,found_id text,lost_revision integer,found_revision integer)
              ON (m.lost_post_id,m.found_post_id,m.lost_revision,m.found_revision)
                = (x.lost_id,x.found_id,x.lost_revision,x.found_revision)
            ORDER BY m.lost_post_id,m.found_post_id`, [JSON.stringify(records)]);
        }
        await finish(client);
      });
      return 'matched';
    } catch (error) {
      if (error instanceof LeaseLost) return 'stale';
      const context = { worker: 'matching' as const, step, event_id: event.event_id, post_id: event.post_id,
        revision: event.revision, attempts: event.attempts };
      reportDocumentFailure(logger, context, error);
      const state = event.attempts >= 4 ? 'failed' : 'queued';
      try {
        const result = await db.query(`UPDATE public.post_match_outbox SET delivery_status=$3,lease_id=NULL,lease_until=NULL,
          next_attempt_at=now()+$4 * interval '1 second'
          WHERE event_id=$1 AND lease_id=$2 AND lease_until > clock_timestamp()`, [...job, state, 2 ** event.attempts]);
        return !result.rowCount ? 'stale' : state === 'failed' ? 'failed' : 'retry';
      } catch (statusError) {
        reportDocumentFailure(logger, { ...context, step: 'update_job_status', failed_step: step }, statusError);
        throw statusError;
      }
    }
  };
}
