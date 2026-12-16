import type { FastifyInstance } from 'fastify';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import type { SessionAccess } from '../../shared/session-context.js';
import { api } from '../../shared/http/http.js';
import { sessionHandler } from '../../shared/http/session-http.js';
import { setFoundPostViewer } from '../posts/dismissed-found-posts.js';
import { documentSuggestions } from './document-suggestions.js';
import { eligibleFound, ownOpenLost } from './suggestion-posts.js';

export async function registerMatchingRoutes(app: FastifyInstance, identity: SessionAccess, documentEnabled: boolean,
  semanticEnabled = false) {
  app.get(`${api}/me/posts/:postId/match-suggestions`, sessionHandler(identity, false, async (request, { client, accountId }) => {
    const { postId } = request.params as { postId: string };
    const lost = await ownOpenLost(client, accountId, postId);
    if (isDocumentCategory(lost.categoryId)) {
      return { body: await documentSuggestions(client, accountId, postId, documentEnabled) };
    }
    if (!semanticEnabled) return { body: { strategy: 'semantic', state: 'disabled', items: [] } };
    await setFoundPostViewer(client, accountId);
    await client.query("SELECT set_config('app.notification_recipient', $1, true)", [accountId]);
    const { rows } = await client.query(`
      SELECT p.post_id AS "postId", p.title
      FROM public.notifications n JOIN public.posts p ON p.post_id=n.suggested_found_post_id
      WHERE n.post_id=$1 AND n.recipient_account_id=$2 AND n.event='matchSuggestion'
        AND ${eligibleFound('$2')}
      ORDER BY n.created_at DESC, p.post_id LIMIT 10`, [postId, accountId]);
    return { body: { strategy: 'semantic', state: 'ready', items: rows } };
  }));
}
