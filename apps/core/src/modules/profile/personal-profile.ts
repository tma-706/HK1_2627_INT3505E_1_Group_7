import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { uuid } from '../../shared/uuid.js';

export const defaultName = 'Thành viên';

function nameError(name: unknown) {
  if (typeof name !== 'string' || !name.trim() || [...name].length > 50) {
    return 'Nhập tên hiển thị, tối đa 50 ký tự.';
  }
  const normalized = name.normalize('NFKC');
  const contact = /[^\s@]+@[^\s@]+|(?:https?:\/\/|www\.)|[\p{L}\p{N}-]+\.(?:com|net|org|edu|gov|io|vn|me|info)(?=\W|$)|(?:\p{Nd}[.\s()+-]*){8,}/iu;
  if (contact.test(normalized)) return 'Tên không được chứa thông tin liên hệ, số giấy tờ hoặc liên kết.';
}

export type ProfileRow = { display_name: string; avatar_upload_id: string | null; avatar_public_id: string | null };
export const readProfile = async (client: PoolClient, id: string) =>
  (await client.query<ProfileRow>(`SELECT display_name, avatar_upload_id, avatar_public_id
    FROM public.personal_profiles WHERE account_id = $1`, [id])).rows[0];

export async function updateProfile(client: PoolClient, id: string, at: Date, input: unknown) {
  const body = input as { displayName?: string; avatarUploadId?: string | null };
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
    Object.keys(body).some(k => k !== 'displayName' && k !== 'avatarUploadId')) return { code: 400 } as const;
  if (Object.hasOwn(body, 'displayName')) {
    const message = nameError(body.displayName);
    if (message) return { code: 400, error: { field: 'displayName', code: 'INVALID_DISPLAY_NAME', message } } as const;
  }
  const current = await readProfile(client, id);
  let avatar = current?.avatar_upload_id ?? null;
  let publicId = current?.avatar_public_id ?? null;
  if (body.avatarUploadId !== undefined) {
    if (body.avatarUploadId !== null) {
      if (typeof body.avatarUploadId !== 'string' || !uuid.test(body.avatarUploadId)) return { code: 404 } as const;
      const target = (await client.query<{ status: string }>(`
        SELECT status FROM public.profile_uploads WHERE upload_id = $1 AND account_id = $2 FOR SHARE`,
      [body.avatarUploadId, id])).rows[0];
      if (!target) return { code: 404 } as const;
      if (target.status !== 'ready') return { code: 409 } as const;
    }
    if (avatar !== body.avatarUploadId) {
      avatar = body.avatarUploadId;
      publicId = avatar ? randomUUID() : null;
    }
  }
  const row = (await client.query<ProfileRow>(`INSERT INTO public.personal_profiles
    (account_id, display_name, avatar_upload_id, avatar_public_id) VALUES ($1, $2, $3, $4)
    ON CONFLICT (account_id) DO UPDATE SET display_name = EXCLUDED.display_name,
      avatar_upload_id = EXCLUDED.avatar_upload_id, avatar_public_id = EXCLUDED.avatar_public_id
    RETURNING display_name, avatar_upload_id, avatar_public_id`,
  [id, body.displayName ?? current?.display_name ?? defaultName, avatar, publicId])).rows[0];
  await client.query(`INSERT INTO public.profile_audit (event_id, actor_id, action, target_id, occurred_at)
    VALUES ($1, $2, 'profile_updated', $2, $3)`, [randomUUID(), id, at]);
  return { code: 200, row } as const;
}
