import type { FastifyInstance, FastifyReply } from 'fastify';
import { api, bearer, problem } from '../http.js';
import { registerSessionErrors } from '../session-http.js';
import { fields } from './routes.js';
import { isVerificationToken } from './service.js';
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
  app.post(`${api}/auth/google/challenges`, options, async (request, reply) => {
    const purpose = fields(request.body, ['purpose'])?.purpose;
    if (purpose !== 'register' && purpose !== 'login') return problem(reply, 400);
    return send(reply, await google!.start(purpose));
  });
  app.post(`${api}/accounts/google/preview`, options, async (request, reply) => {
    const input = credential(fields(request.body, ['challenge', 'idToken']));
    return input ? send(reply, await google!.preview(input)) : problem(reply, 400);
  });
  app.post(`${api}/accounts/google`, options, async (request, reply) => {
    const confirmation = fields(request.body, ['confirmation'])?.confirmation;
    return isVerificationToken(confirmation) ? send(reply, await google!.register(confirmation), 201) : problem(reply, 400);
  });
  app.post(`${api}/auth/google/sessions`, options, async (request, reply) => {
    const input = credential(fields(request.body, ['challenge', 'idToken']));
    return input ? send(reply, await google!.login(input)) : problem(reply, 400);
  });
  app.post(`${api}/me/google/challenges`, options, async (request, reply) =>
    send(reply, await google!.startLink(bearer(request.headers.authorization))));
  app.get(`${api}/me/google`, async (request, reply) =>
    send(reply, await google!.state(bearer(request.headers.authorization))));
  app.post(`${api}/me/google`, options, async (request, reply) => {
    const session = bearer(request.headers.authorization);
    if (!session) return problem(reply, 401);
    const input = fields(request.body, ['challenge', 'idToken', 'email', 'currentPassword']);
    const checked = credential(input);
    if (!input || !checked || typeof input.email !== 'string' || input.email.length > 254
      || typeof input.currentPassword !== 'string' || !input.currentPassword || input.currentPassword.length > 256) {
      return problem(reply, 400);
    }
    return send(reply, await google!.link(session, { ...checked, email: input.email, currentPassword: input.currentPassword }), 204);
  });
  app.delete(`${api}/me/google`, options, async (request, reply) => {
    const session = bearer(request.headers.authorization);
    if (!session) return problem(reply, 401);
    const password = fields(request.body, ['currentPassword'])?.currentPassword;
    if (typeof password !== 'string' || !password.length || password.length > 256) return problem(reply, 400);
    return send(reply, await google!.unlink(session, password));
  });
}
