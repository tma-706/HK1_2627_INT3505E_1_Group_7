import type { PoolClient } from 'pg';
import type { PostLocation } from '@lost-found/post-rules/geo';

type LocationRow = { latitude: number | null; longitude: number | null; radius_m: number | null };

// Called with the authenticated author's account ID and a trusted identity DB
// client. No visibility filter: the current published projection can be hidden
// or removed and still readable by its author.
export async function readPublishedPostLocation(
  client: Pick<PoolClient, 'query'>,
  accountId: string,
  postId: string,
): Promise<{ location: PostLocation | null } | undefined> {
  const { rows: [row] } = await client.query<LocationRow>(`
    SELECT location.latitude, location.longitude, location.radius_m
    FROM public.posts AS post
    LEFT JOIN public.published_post_locations AS location USING (post_id)
    WHERE post.post_id = $1 AND post.author_account_id = $2
  `, [postId, accountId]);
  if (!row) return;
  if (row.latitude === null || row.longitude === null) return { location: null };
  const position = { latitude: row.latitude, longitude: row.longitude };
  return { location: row.radius_m === null
    ? { kind: 'point', point: position }
    : { kind: 'circle', center: position, radiusM: row.radius_m } };
}
