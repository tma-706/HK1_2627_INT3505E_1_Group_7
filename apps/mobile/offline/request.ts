import { draftText } from '@lost-found/post-rules/text';

export type Input = Record<string, unknown>;
export type Context = { method: string; input: Input; owner: string; signal?: AbortSignal | null; token: string };

export class OfflineError extends Error {
  constructor(readonly status: number, readonly field?: string, message?: string, readonly code?: string) {
    super(message ?? 'Thao tác chưa hoàn tất.');
  }
}

export function reply(status: number, body?: object) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export function text(input: unknown, field: string, max: number, optional = false) {
  if (!draftText(input, optional ? 0 : 1, max)) throw new OfflineError(400, field, 'Hãy kiểm tra nội dung đã nhập.');
  return input;
}

export function row<T>(value: T | null) {
  if (!value) throw new OfflineError(404);
  return value;
}

export function abortIfNeeded(signal?: AbortSignal | null) {
  if (signal?.aborted) throw new Error('Đã dừng thao tác.');
}
