import type { operations } from './openapi.generated';

export type PublicPostPage = operations['listPublicPosts']['responses'][200]['content']['application/json'];
export type PublicPost = PublicPostPage['items'][number];
export type FoundPostSearchQuery = Pick<NonNullable<operations['listPublicPosts']['parameters']['query']>, 'q' | 'from' | 'to'>;

export class PublicFeedError extends Error {
  constructor(readonly status: number) {
    super(`Gateway trả về HTTP ${status}.`);
  }
}

export async function loadPublicPosts(
  gatewayUrl: string | undefined,
  signal: AbortSignal,
  cursor?: string,
  { q, from, to }: FoundPostSearchQuery = {},
) {
  const origin = gatewayUrl?.trim().replace(/\/+$/, '');
  if (!origin || !/^https:\/\/[^/?#@]+$/i.test(origin)) {
    throw new Error('Cấu hình địa chỉ HTTPS của Gateway trước khi tải bảng tin.');
  }

  const query = new URLSearchParams({ type: 'found' });
  if (q !== undefined) query.set('q', q);
  if (from !== undefined) query.set('from', from);
  if (to !== undefined) query.set('to', to);
  if (cursor !== undefined) query.set('cursor', cursor);
  const response = await fetch(`${origin}/api/v1/posts?${query}`, {
    headers: { Accept: 'application/json' },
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
