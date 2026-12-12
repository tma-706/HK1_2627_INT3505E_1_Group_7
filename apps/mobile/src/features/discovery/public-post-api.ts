import type { PublicPost } from '@lost-found/public-feed';
import { gateway, gatewayFetch } from '../../shared/api/gateway';

export async function loadPost(postId: string, accessToken: string | undefined, signal: AbortSignal) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await gatewayFetch(gateway(`posts/${encodeURIComponent(postId)}`), { cache: 'no-store', headers, signal });
  if (response.status === 404) return null;
  if (response.status !== 200) throw new Error('Chưa tải được bài.');
  const post: PublicPost = await response.json();
  if (!post || post.postId !== postId || post.type !== 'found'
    || post.status !== 'open' || post.visibility !== 'visible') throw new Error('Chi tiết bài không hợp lệ.');
  return post;
}
