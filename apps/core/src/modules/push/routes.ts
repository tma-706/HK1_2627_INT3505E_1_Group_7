import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { tokenDigest } from '../identity/credentials.js';
import type { IdentityService } from '../identity/service.js';
import { api, bearer, problem, sessionProblem } from '../profile/http.js';

const expoToken = /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{1,200}\]$/;
const path = api + '/me/push-devices/current';

export async function registerPushDevices(app: FastifyInstance, identity: IdentityService) {
  async function update(request: FastifyRequest, reply: FastifyReply, register: boolean) {
    reply.header('Cache-Control', 'no-store');
    const token = bearer(request.headers.authorization);
    if (!token) return problem(reply, 401);

    const installation = request.headers['push-installation'];
    if (typeof installation !== 'string' || !/^[a-f0-9]{64}$/.test(installation)) return problem(reply, 400);
    const body = request.body as { expoPushToken?: unknown } | undefined;
    const pushToken = body?.expoPushToken;
    if (register && (!body || Object.keys(body).length !== 1
      || typeof pushToken !== 'string' || !expoToken.test(pushToken))) {
      return problem(reply, 400);
    }

    const installationDigest = tokenDigest(installation);
    const sessionDigest = tokenDigest(token);
    try {
      const result = await identity.withSession(token, true, async (client, account, session) => {
        if (!register) {
          await client.query(`DELETE FROM public.push_devices
            WHERE installation_digest = $1 AND account_id = $2 AND session_digest = $3`,
          [installationDigest, account.account_id, sessionDigest]);
          return true;
        }
        const stored = await client.query(`INSERT INTO public.push_devices AS device
          (installation_digest, binding_id, account_id, session_digest, expo_token)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (installation_digest) DO UPDATE SET
            binding_id = CASE WHEN device.session_digest = EXCLUDED.session_digest
              AND device.expo_token = EXCLUDED.expo_token AND device.disabled_at IS NULL
              THEN device.binding_id ELSE EXCLUDED.binding_id END,
            account_id = EXCLUDED.account_id, session_digest = EXCLUDED.session_digest,
            expo_token = EXCLUDED.expo_token, disabled_at = NULL
          WHERE device.session_digest = EXCLUDED.session_digest OR $6 > (
            SELECT expires_at FROM public.identity_sessions WHERE token_digest = device.session_digest
          )`, [installationDigest, randomUUID(), account.account_id, sessionDigest, pushToken, session.expires_at]);
        return stored.rowCount === 1;
      });
      if (result.status !== 'allowed') return sessionProblem(reply, result.status);
      if (!result.value) return problem(reply, 409);
      return reply.code(204).send();
    } catch (error) {
      if ((error as { constraint?: string }).constraint === 'push_devices_expo_token_key') {
        return problem(reply, 409);
      }
      request.log.error('Push device update failed');
      return problem(reply, 503);
    }
  }

  app.setErrorHandler((error, request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) return problem(reply, 400);
    request.log.error('Push device request failed');
    return problem(reply, 503);
  });
  app.put(path, { bodyLimit: 1024 }, (request, reply) => update(request, reply, true));
  app.delete(path, { bodyLimit: 1024 }, (request, reply) => update(request, reply, false));
}
