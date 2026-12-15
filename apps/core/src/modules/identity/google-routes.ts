import type { FastifyInstance, FastifyReply } from 'fastify';
import { api, problem } from '../../shared/http/http.js';
import { registerSessionErrors } from '../../shared/http/session-http.js';
import { fields } from './routes.js';
import { isVerificationToken } from './policy.js';
import type { GoogleIdentity } from './google.js';

function credential(input: Record<'challenge' | 'idToken', unknown> | null) {
  if (!isVerificationToken(input?.challenge) || typeof input.idToken !== 'string'
    || !input.idToken.length || input.idToken.length > 16384) return;
  return { challenge: input.challenge, idToken: input.idToken };
}

function send(reply: FastifyReply, result: { value: unknown } | {
  status: 400 | 401 | 403 | 409 | 429; code?: string; retryAfter?: number;
}, success = 200) {
  if ('value' in result) return reply.code(success).send(result.value);
  if (result.retryAfter !== undefined) reply.header('Retry-After', result.retryAfter);
  return problem(reply, result.status, undefined, result.code, !result.code);
}

export async function registerGoogleRoutes(app: FastifyInstance, google?: GoogleIdentity) {
  registerSessionErrors(app);
  app.addHook('onRequest', async (request, reply) => {
    if (!google) return problem(reply, 503);
    const retryAfter = await google.limit(request.ip);
    if (retryAfter) return problem(reply.header('Retry-After', retryAfter), 429, undefined, 'google-attempt-limit');
  });
  const options = { bodyLimit: 24 * 1024 };
  app.post(`${api}/auth/google/challenges`, options, async (_request, reply) =>
    send(reply, await google!.start()));
  app.post(`${api}/auth/google/continue`, options, async (request, reply) => {
    const input = credential(fields(request.body, ['challenge', 'idToken']));
    return input ? send(reply, await google!.continueWithGoogle(input)) : problem(reply, 400);
  });
  app.post(`${api}/accounts/google`, options, async (request, reply) => {
    const confirmation = fields(request.body, ['confirmation'])?.confirmation;
    return isVerificationToken(confirmation) ? send(reply, await google!.register(confirmation), 201) : problem(reply, 400);
  });
}
