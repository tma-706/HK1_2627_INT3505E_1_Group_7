import { loadPublicPosts, type PublicPost } from '@lost-found/public-feed';
import { gatewayFetch, gatewayOrigin } from '../../api/gateway';
import { listMyClaims } from '../claims/claim-chat-api';
import { listMyPosts } from '../posts/my-posts-api';

type Page<T> = { items: T[]; nextCursor: string | null };

async function collectPostIds(
  load: (cursor: string | null) => Promise<Page<{ postId: string }>>,
  signal: AbortSignal,
) {
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    if (signal.aborted) throw new Error('Đã hủy tải bảng tin.');
    const page = await load(cursor);
    for (const { postId } of page.items) ids.add(postId);
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('Cursor của tài khoản bị lặp.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return ids;
}

export async function loadFeedExclusions(token: string, signal: AbortSignal) {
  const [owned, claimed] = await Promise.all([
    collectPostIds(cursor => listMyPosts(token, 'found', cursor, signal), signal),
    collectPostIds(cursor => listMyClaims(token, cursor, signal), signal),
  ]);
  return new Set([...owned, ...claimed]);
}

export async function loadVisibleFeedPage(
  excluded: ReadonlySet<string>, signal: AbortSignal, { cursor, shuffle = false }: { cursor?: string; shuffle?: boolean } = {},
) {
  const cursors = new Set<string>();
  const unique = new Map<string, PublicPost>();
  while (true) {
    if (signal.aborted) throw new Error('Đã hủy tải bảng tin.');
    if (cursor) cursors.add(cursor);
    const page = await loadPublicPosts(gatewayOrigin, signal, cursor, {}, gatewayFetch);
    const items = page.items.filter(post => !excluded.has(post.postId));
    if (page.nextCursor && cursors.has(page.nextCursor)) throw new Error('Cursor bảng tin bị lặp.');
    if (shuffle) {
      for (const item of items) {
        if (!unique.has(item.postId)) unique.set(item.postId, item);
      }
      if (!page.nextCursor) break;
    } else if (items.length || !page.nextCursor) {
      return { items, nextCursor: page.nextCursor };
    }
    cursor = page.nextCursor;
  }

  const items = [...unique.values()];
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return { items, nextCursor: null };
}
