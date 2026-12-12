import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { DocumentMatcher, MatchPost, Profile, OcrDocument } from '../documents/providers.js';
import { isDocumentCategory } from '@lost-found/post-rules/categories';

type Source = { post_id: string; type: 'lost' | 'found'; category_id: string; title: string;
  description: string; author_account_id: string; revision: number; document_details: Record<string, string> };
type Candidate = Source & { profiles_private: Profile[] };
const asPost = (p: Candidate): MatchPost => ({ postId: p.post_id, type: p.type,
  categoryId: p.category_id, profiles: p.profiles_private.map(profile => ({fields: profile.fields,
    categoryId: typeof profile.categoryId === 'string' ? profile.categoryId : p.category_id,
    uncertain: profile.uncertain === true, inputConflicts: profile.inputConflicts ?? []})) });

export function createMatchingWorker(db: Pool, provider: DocumentMatcher) {
  return async () => {
    const lease = randomUUID();
    const { rows: [event] } = await db.query<{ event_id: string; post_id: string; attempts: number }>(`WITH due AS (
      SELECT event_id FROM public.post_match_outbox WHERE delivery_status IN ('queued','processing')
      AND next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())
      ORDER BY next_attempt_at, event_id LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE public.post_match_outbox o SET delivery_status = 'processing', lease_id = $1,
      lease_until = now() + interval '120 seconds', attempts = attempts + 1
      FROM due WHERE o.event_id = due.event_id RETURNING o.event_id, o.post_id, o.attempts`, [lease]);
    if (!event) return 'idle';
    try {
      const { rows: [source] } = await db.query<Source>('SELECT * FROM public.document_matching_sources WHERE post_id = $1', [event.post_id]);
      if (source) {
        const { rows } = await db.query<{ image_id: string; documents: OcrDocument[] }>(
          'SELECT image_id,documents FROM public.document_published_ocr WHERE post_id=$1 ORDER BY image_id', [source.post_id]);
        const built = await provider.profiles({ categoryId: source.category_id, title: source.title,
          description: source.description, documentDetails: source.document_details,
          documents: rows.flatMap(row => (row.documents ?? []).map(document => ({
            id: row.image_id + ':' + document.id, imageId: row.image_id,
            full_text: document.full_text, latin_full_text: document.latin_full_text,
            uncertain: document.uncertain,
          }))) });
        await db.query(`INSERT INTO public.document_post_profiles
          (post_id,account_id,revision,category_id,post_type,profiles_private,state)
          VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (post_id) DO UPDATE SET revision=EXCLUDED.revision,
          profiles_private=EXCLUDED.profiles_private,state=EXCLUDED.state,updated_at=now()`,
        [source.post_id, source.author_account_id, source.revision, source.category_id, source.type, JSON.stringify(built.profiles), built.state]);
        const query = asPost({ ...source, profiles_private: built.profiles });
        const categories = [...new Set([source.category_id, ...built.profiles.map(p => p.categoryId)
          .filter((value): value is string => typeof value === 'string' && isDocumentCategory(value))])];
        await db.query('DELETE FROM public.document_match_suggestions WHERE lost_post_id=$1 OR found_post_id=$1', [source.post_id]);
        // Keyset pagination avoids silently dropping candidates when the collection grows.
        let after = '';
        for (;;) {
          await db.query(`UPDATE public.post_match_outbox SET lease_until = now() + interval '120 seconds'
            WHERE event_id=$1 AND lease_id=$2`, [event.event_id, lease]);
          const { rows: candidates } = await db.query<Candidate>(`SELECT s.*, p.profiles_private
            FROM public.document_post_profiles p JOIN public.document_matching_sources s USING (post_id)
            WHERE s.type <> $1 AND s.post_id > $2 COLLATE "C" AND p.revision=s.revision
              AND ('document_other' = ANY($3::text[]) OR s.category_id = ANY($3::text[]) OR s.category_id = 'document_other'
                OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.profiles_private) f WHERE f->>'categoryId' = ANY($3::text[])))
            ORDER BY s.post_id COLLATE "C" LIMIT 50`, [source.type, after, categories]);
          if (!candidates.length) break;
          const ranked = await provider.rank(query, candidates.map(asPost));
          for (const match of ranked.items) {
            const other = candidates.find(p => p.post_id === match.otherPostId)!;
            const lost = source.type === 'lost' ? source : other;
            const found = source.type === 'found' ? source : other;
            await db.query(`INSERT INTO public.document_match_suggestions
              (lost_post_id,found_post_id,lost_account_id,lost_revision,found_revision,score,evidence_level,
               matched_fields,conflicting_fields,matcher_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
              ON CONFLICT (lost_post_id,found_post_id) DO UPDATE SET lost_revision=EXCLUDED.lost_revision,
                found_revision=EXCLUDED.found_revision,score=EXCLUDED.score,evidence_level=EXCLUDED.evidence_level,
                matched_fields=EXCLUDED.matched_fields,conflicting_fields=EXCLUDED.conflicting_fields,
                matcher_version=EXCLUDED.matcher_version,updated_at=now()`,
            [lost.post_id, found.post_id, lost.author_account_id, lost.revision, found.revision,
              match.score, match.evidenceLevel, match.matchedFields, match.conflictingFields, match.matcherVersion]);
          }
          after = candidates.at(-1)!.post_id;
        }
      }
      await db.query(`UPDATE public.post_match_outbox SET delivery_status='completed',lease_id=NULL,lease_until=NULL
        WHERE event_id=$1 AND lease_id=$2`, [event.event_id, lease]);
      return source ? 'matched' : 'skipped';
    } catch {
      await db.query(`UPDATE public.post_match_outbox SET delivery_status=$3,lease_id=NULL,lease_until=NULL,
        next_attempt_at=now()+$4 * interval '1 second' WHERE event_id=$1 AND lease_id=$2`,
      [event.event_id, lease, event.attempts >= 4 ? 'failed' : 'queued', 2 ** event.attempts]);
      return event.attempts >= 4 ? 'failed' : 'retry';
    }
  };
}
