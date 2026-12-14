import type { operations } from './openapi.generated';

export type PublicPostPage = operations['listPublicPosts']['responses'][200]['content']['application/json'];
export type PublicPost = PublicPostPage['items'][number];
export type FoundPostSearchQuery = Pick<NonNullable<operations['listPublicPosts']['parameters']['query']>, 'q' | 'from' | 'to' | 'areaId' | 'searchLat' | 'searchLng' | 'searchRadiusM'>;

export class PublicFeedError extends Error {
  constructor(readonly status: number) {
    super(`Gateway trả về HTTP ${status}.`);
  }
}

export async function loadPublicPosts(
  gatewayUrl: string | undefined,
  signal: AbortSignal,
  cursor?: string,
  { q, from, to, areaId, searchLat, searchLng, searchRadiusM }: FoundPostSearchQuery = {},
  request = (url: string, options: RequestInit) => fetch(url, options),
  accessToken?: string,
) {
  const origin = gatewayUrl?.trim().replace(/\/+$/, '');
  if (!origin || !/^https:\/\/[^/?#@]+$/i.test(origin)) {
    throw new Error('Cấu hình địa chỉ HTTPS của Gateway trước khi tải bảng tin.');
  }

  const query = new URLSearchParams({ type: 'found' });
  if (q !== undefined) query.set('q', q);
  if (areaId !== undefined) query.set('areaId', areaId);
  if (searchLat !== undefined) query.set('searchLat', String(searchLat));
  if (searchLng !== undefined) query.set('searchLng', String(searchLng));
  if (searchRadiusM !== undefined) query.set('searchRadiusM', String(searchRadiusM));
  if (from !== undefined) query.set('from', from);
  if (to !== undefined) query.set('to', to);
  if (cursor !== undefined) query.set('cursor', cursor);
  const response = await request(`${origin}/api/v1/posts?${query}`, {
    headers: { Accept: 'application/json', ...(accessToken && { Authorization: `Bearer ${accessToken}` }) },
    signal,
  });
  if (!response.ok) throw new PublicFeedError(response.status);

  const page: PublicPostPage = await response.json();
  if (!Array.isArray(page?.items) ||
      !(page.nextCursor === null || (typeof page.nextCursor === 'string' && page.nextCursor.length > 0))) {
    throw new Error('Gateway trả về dữ liệu bảng tin không hợp lệ.');
  }
  return page;
}
