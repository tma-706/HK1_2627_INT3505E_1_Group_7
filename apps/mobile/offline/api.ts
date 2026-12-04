import type { PublicPost } from '@lost-found/public-feed';
import { sampleCampusGeo, validateSearchCircle, type Coordinates } from '@lost-found/post-rules/geo';
import type { MyPost } from '../my-posts-api';
import { profileSettings, publicAuthor, registerOrLogin } from './accounts';
import { draftRoute } from './drafts';
import { mediaView, type MediaRow } from './media';
import { readQuestions, suggestQuestions } from './questions';
import { abortIfNeeded, OfflineError, reply, row, type Context, type Input } from './request';
import { revokeSession, sessionOwner } from './session';
import { offlineDb, type DemoPost } from './storage';

type PostRow = { id: string; owner: string; data: string; questions: string; location: string };

function ownedPost(id: string, owner: string) {
  return row(offlineDb().getFirstSync<PostRow>('SELECT * FROM posts WHERE id = ? AND owner = ?', id, owner));
}

function postQuestions([id, action]: string[], { method, owner, input }: Context) {
  const post = ownedPost(id, owner);
  if ((JSON.parse(post.data) as MyPost).type !== 'found') throw new OfflineError(404);
  if (action === 'verification-question-suggestions' && method === 'POST') return suggestQuestions();
  if (action === 'verification-questions' && method === 'GET') return reply(200, { questions: JSON.parse(post.questions) });
  if (action === 'verification-questions' && method === 'PUT') {
    const next = readQuestions(input);
    offlineDb().runSync('UPDATE posts SET questions = ? WHERE id = ?', JSON.stringify(next), id);
    return reply(200, { questions: next });
  }
  throw new OfflineError(404);
}

function publicPost(saved: PostRow): PublicPost | undefined {
  const post: MyPost = JSON.parse(saved.data);
  if (post.type !== 'found' || post.status !== 'open' || post.visibility !== 'visible' || !post.custody) return;
  return {
    postId: post.postId, type: post.type, title: post.title, description: post.description,
    categoryId: post.categoryId, areaId: post.areaId, publicLocationLabel: post.publicLocationLabel,
    occurredAt: post.occurredAt, publishedAt: post.publishedAt, photos: post.photos,
    status: 'open', visibility: 'visible', custody: post.custody, shareUrl: '',
    author: publicAuthor(saved.owner),
  };
}

function withoutSearchPoint({ searchPoint, ...post }: DemoPost) {
  return post;
}

function withinRadius(a: Coordinates, b: Coordinates, radius: number) {
  const radians = Math.PI / 180;
  const h = Math.sin((a.latitude - b.latitude) * radians / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) *
    Math.sin((a.longitude - b.longitude) * radians / 2) ** 2;
  return 12_742_017.6 * Math.asin(Math.sqrt(Math.min(1, h))) <= radius;
}

function page<T>(items: T[], query: URLSearchParams) {
  const offset = Number(query.get('cursor') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new OfflineError(400, 'cursor');
  return reply(200, { items: items.slice(offset, offset + 20), nextCursor: items.length > offset + 20 ? String(offset + 20) : null });
}

function publicFeed(query: URLSearchParams) {
  const demos = offlineDb().getAllSync<{ data: string }>('SELECT data FROM demo_posts').map(row => JSON.parse(row.data) as DemoPost);
  const center = { latitude: Number(query.get('searchLat')), longitude: Number(query.get('searchLng')) };
  const radius = Number(query.get('searchRadiusM'));
  const geo = ['searchLat', 'searchLng', 'searchRadiusM'].some(key => query.has(key));
  if (geo && !validateSearchCircle(center, radius, sampleCampusGeo)) throw new OfflineError(400);
  // New posts have no public subarea. Never search using an author's private pin.
  const posts: PublicPost[] = demos.filter(post => !geo || withinRadius(center, post.searchPoint, radius)).map(withoutSearchPoint);
  if (!geo) {
    for (const saved of offlineDb().getAllSync<PostRow>("SELECT * FROM posts WHERE type = 'found'")) {
      const item = publicPost(saved);
      if (item) posts.push(item);
    }
  }
  const area = query.get('areaId'), q = query.get('q')?.normalize('NFC').toLowerCase();
  const from = query.get('from'), to = query.get('to');
  const items = posts.filter(post =>
    (!q || (post.title + ' ' + post.description).normalize('NFC').toLowerCase().includes(q)) &&
    (!area || post.areaId === area) && (!from || Date.parse(post.occurredAt) >= Date.parse(from)) &&
    (!to || Date.parse(post.occurredAt) < Date.parse(to)),
  ).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.postId.localeCompare(a.postId));
  return page(items, query);
}

function readPublicPost(id: string) {
  const demo = offlineDb().getFirstSync<{ data: string }>('SELECT data FROM demo_posts WHERE id = ?', id);
  if (demo) return reply(200, withoutSearchPoint(JSON.parse(demo.data)));
  const saved = row(offlineDb().getFirstSync<PostRow>("SELECT * FROM posts WHERE id = ? AND type = 'found'", id));
  return reply(200, row(publicPost(saved) ?? null));
}

function myPosts([id, action]: string[], query: URLSearchParams, owner: string) {
  if (id) {
    const post = ownedPost(id, owner);
    if (action === 'interaction-history') return reply(200, { items: [], nextCursor: null });
    if (!action) return reply(200, JSON.parse(post.data));
    throw new OfflineError(404);
  }
  const type = query.get('type');
  const posts = offlineDb().getAllSync<{ data: string }>(`SELECT data FROM posts
    WHERE owner = ? AND type = ? ORDER BY published_at DESC, id DESC`, owner, type);
  return page(posts.map(post => JSON.parse(post.data) as MyPost), query);
}

function mediaRoute([id, action]: string[], { method, owner }: Context) {
  if (action || method !== 'GET') throw new OfflineError(404);
  const photo = row(offlineDb().getFirstSync<MediaRow>('SELECT * FROM media WHERE id = ? AND owner = ?', id, owner));
  return reply(200, mediaView(photo));
}

export async function offlineFetch(url: string, options?: RequestInit) {
  try {
    abortIfNeeded(options?.signal);
    const { pathname, searchParams } = new URL(url);
    const path = pathname.slice('/api/v1/'.length);
    const [resource, ...rest] = path.split('/').map(decodeURIComponent);
    const method = options?.method ?? 'GET';
    const input: Input = typeof options?.body === 'string' ? JSON.parse(options.body) : {};
    if (method === 'POST' && (path === 'accounts' || path === 'auth/sessions')) {
      return await registerOrLogin(path, input, options?.signal);
    }
    if (resource === 'posts' && method === 'GET' && rest.length <= 1) {
      return rest.length ? readPublicPost(rest[0]) : publicFeed(searchParams);
    }
    const token = new Headers(options?.headers).get('authorization')?.replace(/^Bearer /, '') ?? '';
    const owner = sessionOwner(token);
    if (!owner) throw new OfflineError(401);
    const context = { method, input, owner, signal: options?.signal, token };
    if (path === 'auth/sessions/current' && method === 'DELETE') {
      revokeSession(token);
      return reply(204);
    }
    if (path === 'me/profile' || path === 'me/password') return await profileSettings(path, context);
    if (resource === 'me' && rest[0] === 'posts' && method === 'GET') return myPosts(rest.slice(1), searchParams, owner);
    if (resource === 'post-drafts') return draftRoute(rest, context);
    if (resource === 'posts') return postQuestions(rest, context);
    if (resource === 'uploads') return mediaRoute(rest, context);
    throw new OfflineError(404);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    if (error instanceof OfflineError) return reply(error.status, {
      title: error.message, code: error.code, ...(error.field && { errors: [{ field: error.field, message: error.message }] }),
    });
    console.error('Lỗi xử lý dữ liệu cục bộ', error);
    return reply(503, { title: 'Thiết bị chưa xử lý được yêu cầu.' });
  }
}
