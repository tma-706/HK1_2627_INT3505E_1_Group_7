import { createHmac, timingSafeEqual } from 'node:crypto';

type Position = [string, string];
type Query = { limit?: unknown; cursor?: unknown };

export function pagination(query: Query) {
  const limit = query.limit === undefined ? 20
    : typeof query.limit === 'string' && /^\d+$/.test(query.limit) ? Number(query.limit) : NaN;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return;
  if (query.cursor !== undefined && (typeof query.cursor !== 'string' || !query.cursor)) return;
  return { limit, cursor: query.cursor };
}

export function cursorCodec(secret: string, scope: readonly unknown[]) {
  const prefix = JSON.stringify(scope) + '.';
  const sign = (payload: string) => createHmac('sha256', secret).update(prefix + payload).digest();
  return {
    encode(at: Date | string, id: string) {
      const payload = Buffer.from(JSON.stringify([typeof at === 'string' ? at : at.toISOString(), id])).toString('base64url');
      return payload + '.' + sign(payload).toString('base64url');
    },
    decode(cursor: string): Position | undefined {
      const [payload, signature, extra] = cursor.split('.');
      if (!payload || !signature || extra !== undefined) return;
      const provided = Buffer.from(signature, 'base64url');
      const expected = sign(payload);
      if (provided.length !== expected.length || provided.toString('base64url') !== signature ||
          !timingSafeEqual(provided, expected)) return;
      try {
        const decoded = Buffer.from(payload, 'base64url');
        if (decoded.toString('base64url') !== payload) return;
        const pair: unknown = JSON.parse(decoded.toString('utf8'));
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' ||
            typeof pair[1] !== 'string' || !pair[1]) return;
        const date = pair[0].replace(/(\.\d{3})\d{3}Z$/, '$1Z');
        const at = new Date(date);
        if (Number.isFinite(+at) && at.toISOString() === date) return [pair[0], pair[1]];
      } catch {
        return;
      }
    },
  };
}

export function page<Row, Item>(rows: Row[], limit: number, dto: (row: Row) => Item, cursor: (row: Row) => string) {
  const items = rows.slice(0, limit);
  return { items: items.map(dto), nextCursor: rows.length > limit ? cursor(items[items.length - 1]) : null };
}

export function pagePosition(query: Query, secret: string, scope: readonly unknown[]) {
  const params = pagination(query);
  if (!params) return;
  const { cursor, limit } = params;
  const codec = cursorCodec(secret, [...scope, limit]);
  const after = cursor ? codec.decode(cursor) : undefined;
  if (cursor && !after) return;
  return { limit, after, encode: codec.encode };
}
