import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import type { createMediaStorage } from '../media/storage.js';
import type { SessionContext } from '../../shared/session-context.js';
import { OperationError } from '../../shared/operation-error.js';
import { api, problem } from '../../shared/http/http.js';

export type PostStorage = ReturnType<typeof createMediaStorage>;

export function postPhoto(origin: string, postId: string, imageId: string) {
  return { imageId, url: `${origin}${api}/posts/${encodeURIComponent(postId)}/photos/${encodeURIComponent(imageId)}` };
}

export async function privatePostPhoto(storage: PostStorage | undefined, imageId: string, key: string, expiresAt: Date) {
  const url = await storage?.signPostPreview(key, 'image/webp', expiresAt);
  if (!url) throw new Error('Private post photo is temporarily unavailable');
  return { imageId, url };
}

export async function readPublicPhotos(db: Pool | PoolClient, postIds: string[], origin: string) {
  const photos = new Map<string, ReturnType<typeof postPhoto>[]>();
  if (!postIds.length) return photos;
  const { rows } = await db.query<{ post_id: string; image_id: string }>(`
    SELECT post_id, image_id FROM public.public_post_renditions
    WHERE post_id = ANY($1::text[]) ORDER BY post_id, position`, [postIds]);
  for (const image of rows) {
    const list = photos.get(image.post_id) ?? [];
    list.push(postPhoto(origin, image.post_id, image.image_id));
    photos.set(image.post_id, list);
  }
  return photos;
}

export async function readOwnerPhotos(client: PoolClient, postIds: string[], accountId: string, expiresAt: Date,
  origin: string, storage?: PostStorage) {
  const photos = new Map<string, ReturnType<typeof postPhoto>[]>();
  if (!postIds.length) return photos;
  const { rows } = await client.query<{ post_id: string; image_id: string; rendition_key: string; is_public: boolean }>(`
    SELECT photo.post_id, photo.image_id, photo.rendition_key,
      (post.type = 'found' AND post.status = 'open' AND post.visibility = 'visible') AS is_public
    FROM public.published_post_photos photo JOIN public.posts post USING (post_id)
    WHERE post.author_account_id = $1 AND photo.post_id = ANY($2::text[])
    ORDER BY photo.post_id, photo.position`, [accountId, postIds]);
  const images = await Promise.all(rows.map(photo => photo.is_public
    ? postPhoto(origin, photo.post_id, photo.image_id)
    : privatePostPhoto(storage, photo.image_id, photo.rendition_key, expiresAt)));
  for (const [index, photo] of rows.entries()) {
    const list = photos.get(photo.post_id) ?? [];
    list.push(images[index]);
    photos.set(photo.post_id, list);
  }
  return photos;
}

export async function readInteractionItem({ client, accountId, expiresAt }: SessionContext, postId: string,
  origin: string, storage?: PostStorage) {
  const { rows: [item] } = await client.query<{
    title: string; imageId: string | null; key: string | null; publicPhoto: boolean;
  }>(`
    SELECT p.title, photo.image_id AS "imageId", photo.rendition_key AS key,
      (p.type = 'found' AND p.status = 'open' AND p.visibility = 'visible') AS "publicPhoto"
    FROM public.posts p LEFT JOIN LATERAL (
      SELECT image_id, rendition_key FROM public.published_post_photos
      WHERE post_id = p.post_id ORDER BY position LIMIT 1
    ) photo ON true
    WHERE p.post_id = $2 AND (
      (p.type = 'lost' AND p.author_account_id = $1)
      OR (p.type = 'found' AND p.visibility = 'visible' AND (
        p.author_account_id = $1 OR EXISTS (
          SELECT 1 FROM public.post_interactions i WHERE i.post_id = p.post_id
            AND i.interaction_kind = 'claim' AND i.sender_account_id = $1
        )
      ))
    )`, [accountId, postId]);
  if (!item) throw new OperationError(404);
  const photo = item.imageId && item.key && (item.publicPhoto
    ? postPhoto(origin, postId, item.imageId)
    : await privatePostPhoto(storage, item.imageId, item.key, expiresAt));
  return { title: item.title, ...(photo && { photo }) };
}

export function registerPublicPostPhotos(app: FastifyInstance, db: Pool, storage?: PostStorage) {
  app.get<{ Params: { postId: string; imageId: string } }>(`${api}/posts/:postId/photos/:imageId`, async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    try {
      const { postId, imageId } = request.params;
      const { rows: [photo] } = await db.query<{ rendition_key: string }>(`
        SELECT rendition_key FROM public.public_post_renditions
        WHERE post_id = $1 AND image_id = $2`, [postId, imageId]);
      if (!photo) return problem(reply, 404);
      if (!storage) return problem(reply, 503);
      const bytes = await storage.readAvatar(photo.rendition_key);
      return bytes ? reply.type('image/webp').send(bytes) : problem(reply, 503);
    } catch {
      request.log.error('Public post photo could not be loaded');
      return problem(reply, 503);
    }
  });
}
