type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;

export class OperationError extends Error {
  constructor(readonly status: ErrorStatus, readonly field?: string, readonly code?: string,
    readonly retryAfter?: number) {
    super('Operation did not complete');
  }
}
