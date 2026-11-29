import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { isRegistrationPassword, type IdentityService } from '../identity/service.js';
import { api, avatarUrl, bearer, problem, sessionProblem, uuid } from './http.js';

const defaultName = 'Thành viên';

function nameError(name: unknown) {
  if (typeof name !== 'string' || !name.trim() || [...name].length < 2 || [...name].length > 50) {
    return 'Nhập tên hiển thị từ 2 đến 50 ký tự.';
  }
  const normalized = name.normalize('NFKC');
  const contact = /[^\s@]+@[^\s@]+|(?:https?:\/\/|www\.)|[\p{L}\p{N}-]+\.(?:com|net|org|edu|gov|io|vn|me|info)(?=\W|$)|(?:\p{Nd}[.\s()+-]*){8,}/iu;
  if (contact.test(normalized)) return 'Tên không được chứa thông tin liên hệ, số giấy tờ hoặc liên kết.';
}

type ProfileRow = { display_name: string; avatar_upload_id: string | null; avatar_public_id: string | null };
const readProfile = async (client: PoolClient, id: string) =>
  (await client.query<ProfileRow>(`SELECT display_name, avatar_upload_id, avatar_public_id
    FROM public.personal_profiles WHERE account_id = $1`, [id])).rows[0];

const statusValues = ['active', 'unverified', 'temporarilyLoginLocked', 'moderationLocked'];
const statusExpression = `CASE WHEN a.moderation_until > $3 THEN 'moderationLocked'
  WHEN a.verified_at IS NULL THEN 'unverified'
  WHEN l.locked_until > $3 THEN 'temporarilyLoginLocked' ELSE 'active' END`;

export async function registerProfile(app: FastifyInstance, identity: IdentityService, origin: string, secret: string) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) return problem(reply, 400);
    request.log.error('Profile operation did not complete');
    return problem(reply, 503);
  });
  function profileDto(id: string, email: string, row?: ProfileRow) {
    return { accountId: id, email, displayName: row?.display_name ?? defaultName,
      avatarUrl: row?.avatar_public_id ? avatarUrl(origin, row.avatar_public_id) : null };
  }
  app.get(`${api}/me/profile`, async (request, reply) => {
    const result = await identity.withSession(bearer(request.headers.authorization), false, async (client, account) =>
      profileDto(account.account_id, account.email_normalized, await readProfile(client, account.account_id)));
    return result.status === 'allowed' ? result.value : sessionProblem(reply, result.status);
  });
  app.patch(`${api}/me/profile`, { bodyLimit: 8192 }, async (request, reply) => {
    const result = await identity.withSession(bearer(request.headers.authorization), true, async (client, account, _, at) => {
      const body = request.body as { displayName?: string; avatarUploadId?: string | null };
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
        Object.keys(body).some(k => k !== 'displayName' && k !== 'avatarUploadId')) return { code: 400 } as const;
      if (Object.hasOwn(body, 'displayName')) {
        const message = nameError(body.displayName);
        if (message) return { code: 400, error: { field: 'displayName', code: 'INVALID_DISPLAY_NAME', message } } as const;
      }
      const current = await readProfile(client, account.account_id);
      let avatar = current?.avatar_upload_id ?? null;
      let publicId = current?.avatar_public_id ?? null;
      if (body.avatarUploadId !== undefined) {
        if (body.avatarUploadId !== null) {
          if (typeof body.avatarUploadId !== 'string' || !uuid.test(body.avatarUploadId)) return { code: 404 } as const;
          const target = (await client.query<{ status: string }>(`
            SELECT status FROM public.profile_uploads WHERE upload_id = $1 AND account_id = $2 FOR SHARE`,
          [body.avatarUploadId, account.account_id])).rows[0];
          if (!target) return { code: 404 } as const;
          if (target.status !== 'ready') return { code: 409 } as const;
        }
        if (avatar !== body.avatarUploadId) {
          avatar = body.avatarUploadId;
          publicId = avatar ? randomUUID() : null;
        }
      }
      const id = account.account_id;
      const row = (await client.query<ProfileRow>(`INSERT INTO public.personal_profiles
        (account_id, display_name, avatar_upload_id, avatar_public_id) VALUES ($1, $2, $3, $4)
        ON CONFLICT (account_id) DO UPDATE SET display_name = EXCLUDED.display_name,
          avatar_upload_id = EXCLUDED.avatar_upload_id, avatar_public_id = EXCLUDED.avatar_public_id
        RETURNING display_name, avatar_upload_id, avatar_public_id`,
      [id, body.displayName ?? current?.display_name ?? defaultName, avatar, publicId])).rows[0];
      await client.query(`INSERT INTO public.profile_audit (event_id, actor_id, action, target_id, occurred_at)
        VALUES ($1, $2, 'profile_updated', $2, $3)`, [randomUUID(), id, at]);
      return { code: 200, profile: profileDto(id, account.email_normalized, row) } as const;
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

  function cursorSignature(key: string, id: string) {
    return createHmac('sha256', secret).update(JSON.stringify(['accounts', key, id])).digest();
  }
  app.get<{ Querystring: { q?: string; status?: string; cursor?: string; limit?: string } }>(
    `${api}/admin/accounts`, async (request, reply) => {
      const result = await identity.withSession(bearer(request.headers.authorization), false, async (client, account, _, at) => {
        const admin = account.role === 'admin' && (await client.query(
          'SELECT 1 FROM public.account_lookup_permissions WHERE account_id = $1', [account.account_id])).rowCount;
        if (!admin) return { code: 403 } as const;
        const { q, status, cursor, limit = '20' } = request.query;
        if ((q !== undefined && (typeof q !== 'string' || !q)) ||
          (status !== undefined && !statusValues.includes(status)) ||
          typeof limit !== 'string' || !/^\d{1,2}$/.test(limit) || +limit < 1 || +limit > 50) return { code: 400 } as const;
        const key = JSON.stringify([account.account_id, q ?? null, status ?? null]);
        let after: string | null = null;
        if (cursor !== undefined) {
          const match = typeof cursor === 'string' && /^([\da-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(cursor);
          if (!match || !uuid.test(match[1]) || !timingSafeEqual(Buffer.from(match[2], 'base64url'),
            cursorSignature(key, match[1]))) return { code: 400 } as const;
          after = match[1];
        }
        const { rows } = await client.query<{ accountId: string }>(`SELECT a.account_id AS "accountId",
            a.email_normalized AS email, a.role, COALESCE(p.display_name, 'Thành viên') AS "displayName",
            ${statusExpression} AS status
          FROM public.identity_accounts a
          LEFT JOIN public.personal_profiles p USING (account_id)
          LEFT JOIN public.identity_login_windows l ON l.email_normalized = a.email_normalized
          WHERE ($1::text IS NULL OR strpos(lower(a.email_normalized), lower($1)) > 0
            OR strpos(lower(COALESCE(p.display_name, 'Thành viên')), lower($1)) > 0)
            AND ($2::text IS NULL OR ${statusExpression} = $2)
            AND ($4::uuid IS NULL OR (a.created_at, a.account_id) < (
              SELECT created_at, account_id FROM public.identity_accounts WHERE account_id = $4))
          ORDER BY a.created_at DESC, a.account_id DESC LIMIT $5`, [q ?? null, status ?? null, at, after, +limit + 1]);
        const items = rows.slice(0, +limit);
        const last = rows.length > +limit ? items.at(-1)?.accountId : undefined;
        await client.query(`INSERT INTO public.profile_audit (event_id, actor_id, action, occurred_at)
          VALUES ($1, $2, 'admin_accounts_read', $3)`, [randomUUID(), account.account_id, at]);
        return { code: 200, page: { items, nextCursor: last ? `${last}.${cursorSignature(key, last).toString('base64url')}` : null } } as const;
      });
      if (result.status !== 'allowed') return sessionProblem(reply, result.status);
      return result.value.code === 200 ? result.value.page : problem(reply, result.value.code);
    });
}
