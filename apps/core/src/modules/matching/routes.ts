import type { FastifyInstance } from 'fastify';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { IdentityService } from '../identity/service.js';
import { api, uuid } from '../profile/http.js';
import { draftHandler } from '../posts/draft-http.js';
import { DraftError } from '../posts/draft-policy.js';
import { documentActor } from '../documents/reviews.js';

export async function registerMatchingRoutes(app: FastifyInstance, identity: IdentityService) {
  app.get(`${api}/me/posts/:postId/match-suggestions`, draftHandler(identity, false, async (request, context) => {
    const { postId } = request.params as { postId: string };
    if (!uuid.test(postId)) throw new DraftError(404);
    const { rows: [post] } = await context.client.query<{ type: string; category_id: string }>(
      'SELECT type,category_id FROM public.posts WHERE post_id=$1 AND author_account_id=$2', [postId, context.accountId]);
    if (!post || post.type !== 'lost') throw new DraftError(404);
    if (!isDocumentCategory(post.category_id)) return { body: { state: 'disabled', items: [] } };
    await documentActor(context.client, context.accountId);
    const { rows: [profile] } = await context.client.query<{ state: string }>(
      'SELECT state FROM public.document_post_profiles WHERE post_id=$1', [postId]);
    const { rows: items } = await context.client.query(`SELECT m.found_post_id AS "postId", p.title,
      m.score, m.evidence_level AS "evidenceLevel",m.matched_fields AS "matchedFields",
      m.conflicting_fields AS "conflictingFields" FROM public.document_match_suggestions m
      JOIN public.posts p ON p.post_id=m.found_post_id
      JOIN public.posts lost ON lost.post_id=m.lost_post_id
      JOIN public.post_drafts fd ON fd.published_post_id=p.post_id AND fd.revision=m.found_revision
      JOIN public.post_drafts ld ON ld.published_post_id=lost.post_id AND ld.revision=m.lost_revision
      WHERE m.lost_post_id=$1 AND p.status='open' AND p.visibility='visible'
        AND lost.status='open' AND lost.visibility='visible'
      ORDER BY CASE m.evidence_level WHEN 'strong' THEN 0 WHEN 'moderate' THEN 1 ELSE 2 END,m.score DESC,m.found_post_id LIMIT 10`, [postId]);
    const { rows: [delivery] } = await context.client.query<{ delivery_status: string }>(
      'SELECT delivery_status FROM public.document_match_delivery WHERE post_id=$1 AND author_account_id=$2 ORDER BY revision DESC LIMIT 1', [postId, context.accountId]);
    const state = !process.env.LF_MATCHING_SERVICE_URL ? 'disabled' : delivery?.delivery_status === 'failed' ? 'failed'
      : delivery?.delivery_status !== 'completed' ? 'processing' : profile?.state ?? 'processing';
    return { body: { state, items } };
  }));
}
