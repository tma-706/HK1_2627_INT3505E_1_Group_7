import type { PoolClient } from 'pg';
import { lostDeadline } from '../posts/lost-expiry.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { documentActor } from '../documents/reviews.js';
import { eligibleFound } from './suggestion-posts.js';

type DocumentState = 'disabled' | 'processing' | 'failed' | 'ready' | 'insufficientData';
type DocumentItem = { postId: string; title: string; score: number; evidenceLevel: 'weak' | 'moderate' | 'strong';
  matchedFields: string[]; conflictingFields: string[] };

export async function documentSuggestions(client: PoolClient, accountId: string, postId: string, enabled: boolean) {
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

  await setFoundPostViewer(client, accountId);
  const { rows } = await client.query<DocumentItem>(`SELECT m.found_post_id AS "postId", p.title, m.score,
      m.evidence_level AS "evidenceLevel", m.matched_fields AS "matchedFields", m.conflicting_fields AS "conflictingFields"
    FROM public.document_match_suggestions m
    JOIN public.posts p ON p.post_id=m.found_post_id
    JOIN public.posts lost ON lost.post_id=m.lost_post_id
    JOIN public.post_drafts fd ON fd.published_post_id=p.post_id AND fd.revision=m.found_revision
    JOIN public.post_drafts ld ON ld.published_post_id=lost.post_id AND ld.revision=m.lost_revision
    WHERE m.lost_post_id=$1 AND ${eligibleFound('$2')}
      AND lost.status='open' AND lost.visibility='visible' AND ${lostDeadline('lost')} > statement_timestamp()
    ORDER BY CASE m.evidence_level WHEN 'strong' THEN 0 WHEN 'moderate' THEN 1 ELSE 2 END,m.score DESC,m.found_post_id
    LIMIT 10`, [postId, accountId]);
  return view('ready', rows);
}
