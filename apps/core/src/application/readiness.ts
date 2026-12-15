import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

type Dependencies = {
  db: Pool;
  identityDb?: Pool;
  imageWorkerDb?: Pool;
  media?: { ready(): Promise<unknown> };
};

export function registerReadiness(app: FastifyInstance, { db, identityDb, imageWorkerDb, media }: Dependencies) {
  app.get('/ready', async (_request, reply) => {
    try {
      await Promise.all([
        db.query('SELECT 1 FROM public.posts LIMIT 1'),
        identityDb?.query(`SELECT EXISTS (SELECT FROM public.identity_sessions),
          EXISTS (SELECT ownership_confirmed_at FROM public.claim_conversations),
          EXISTS (SELECT suggested_found_post_id FROM public.notifications),
          EXISTS (SELECT lost_renewed_until FROM public.posts),
          has_table_privilege(current_user, 'public.notifications', 'INSERT')
            AND has_function_privilege(current_user, 'public.deliver_return_reminders()', 'EXECUTE') AS compatible`)
          .then(result => {
            if (!result.rows[0].compatible) throw new Error('Database workflow permissions missing');
          }),
        media?.ready(),
        imageWorkerDb?.query(`SELECT EXISTS (SELECT cleaned_at FROM public.profile_uploads),
          EXISTS (SELECT cleaned_at FROM public.draft_photo_uploads)`),
      ]);
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
