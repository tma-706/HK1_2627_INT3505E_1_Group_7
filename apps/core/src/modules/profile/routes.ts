import type { FastifyInstance } from 'fastify';
import { isRegistrationPassword } from '../identity/policy.js';
import type { IdentityService } from '../identity/service.js';
import { api, bearer, problem, sessionProblem } from '../../shared/http/http.js';
import { avatarUrl } from './avatar-url.js';
import { defaultName, readProfile, updateProfile, type ProfileRow } from './personal-profile.js';

export async function registerProfile(app: FastifyInstance, identity: Pick<IdentityService, 'withSession' | 'changePassword'>, origin: string) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) return problem(reply, 400);
    request.log.error('Profile operation did not complete');
    return problem(reply, 503);
  });
  function profileDto(id: string, email: string, hasPassword: boolean, row?: ProfileRow) {
    return { accountId: id, email, hasPassword, displayName: row?.display_name ?? defaultName,
      avatarUrl: row?.avatar_public_id ? avatarUrl(origin, row.avatar_public_id) : null };
  }
  app.get(`${api}/me/profile`, async (request, reply) => {
    const result = await identity.withSession(bearer(request.headers.authorization), false, async (client, account) =>
      profileDto(account.account_id, account.email_normalized, account.has_password, await readProfile(client, account.account_id)));
    return result.status === 'allowed' ? result.value : sessionProblem(reply, result.status);
  });
  app.patch(`${api}/me/profile`, { bodyLimit: 8192 }, async (request, reply) => {
    const result = await identity.withSession(bearer(request.headers.authorization), true, async (client, account, _, at) => {
      const update = await updateProfile(client, account.account_id, at, request.body);
      if (update.code !== 200) return update;
      return { code: 200, profile: profileDto(account.account_id, account.email_normalized, account.has_password, update.row) } as const;
    });
    if (result.status !== 'allowed') return sessionProblem(reply, result.status);
    return result.value.code === 200 ? result.value.profile : problem(reply, result.value.code, result.value.error);
  });
  app.put(`${api}/me/password`, { bodyLimit: 8192 }, async (request, reply) => {
    const input = request.body as { currentPassword?: unknown; newPassword?: unknown };
    if (!input || typeof input !== 'object' || Object.keys(input).length !== 2 ||
      typeof input.currentPassword !== 'string' || !input.currentPassword ||
      !isRegistrationPassword(input.newPassword)) {
      return problem(reply, 400, { field: 'newPassword', code: 'INVALID_PASSWORD', message: 'Kiểm tra dữ liệu và giới hạn 15–128 ký tự của mật khẩu mới.' });
    }
    const result = await identity.changePassword(bearer(request.headers.authorization), input.currentPassword, input.newPassword);
    if (result.status !== 'allowed') return sessionProblem(reply, result.status);
    switch (result.value.kind) {
      case 'changed': return reply.code(204).send();
      case 'invalidSession': return problem(reply, 401);
      case 'locked':
        return problem(reply.header('Retry-After', String(result.value.retryAfter)), 429);
      case 'wrongPassword':
        return problem(reply, 422, { field: 'currentPassword', code: 'WRONG_PASSWORD', message: 'Mật khẩu hiện tại không đúng.' });
      case 'samePassword':
        return problem(reply, 422, { field: 'newPassword', code: 'SAME_PASSWORD', message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
    }
  });
}
