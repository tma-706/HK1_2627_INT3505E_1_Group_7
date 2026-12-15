import type { FastifyInstance } from 'fastify';

export function registerSecurityHeaders(app: FastifyInstance) {
  // TLS terminates upstream. Apply the policy to the public host only.
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Strict-Transport-Security', 'max-age=31536000');
    reply.header('X-Content-Type-Options', 'nosniff');
  });
}
