/** Allowlisted diagnostics: never serialize an exception, request or service body. */
export class InternalDocumentServiceError extends Error {
  constructor(readonly code: 'SERVICE_AUTH_CONFIGURATION' | 'SERVICE_HTTP_ERROR' | 'SERVICE_TIMEOUT' |
    'SERVICE_NETWORK_ERROR' | 'SERVICE_EMPTY_RESPONSE' | 'SERVICE_RESPONSE_TOO_LARGE' |
    'SERVICE_RESPONSE_READ_ERROR' | 'SERVICE_INVALID_JSON' | 'SERVICE_CONTRACT_ERROR', readonly status?: number) {
    super(code);
    this.name = 'InternalDocumentServiceError';
  }
}

export type DocumentStep = 'claim_job' | 'load_source' | 'load_ocr' | 'create_profiles' | 'persist_profiles' |
  'load_candidates' | 'rank_candidates' | 'write_matches' | 'notify_matches' | 'complete_job' |
  'renew_lease' | 'update_job_status' | 'worker_loop';
export type DocumentLogger = { error(details: Record<string, unknown>, message: string): void };
type Context = { worker: 'matching' | 'processing'; step: DocumentStep; event_id?: string; post_id?: string;
  revision?: number; attempts?: number; failed_step?: DocumentStep };

export function reportDocumentFailure(logger: DocumentLogger | undefined, context: Context, error: unknown) {
  if (!logger) return;
  const details: Record<string, unknown> = { event: 'document_job_error', worker: context.worker, step: context.step };
  for (const key of ['event_id', 'post_id'] as const) {
    const value = context[key];
    if (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(value)) details[key] = value;
  }
  for (const key of ['revision', 'attempts'] as const) {
    const value = context[key];
    if (Number.isSafeInteger(value) && value! >= 0) details[key] = value;
  }
  if (context.failed_step) details.failed_step = context.failed_step;
  if (error instanceof InternalDocumentServiceError) {
    details.error_code = error.code;
    if (error.status !== undefined && Number.isInteger(error.status) && error.status >= 100 && error.status <= 599) {
      details.http_status = error.status;
    }
  } else if (error && typeof error === 'object' && 'code' in error &&
      typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code)) {
    details.error_code = 'DATABASE_ERROR';
    details.sqlstate = error.code;
  } else {
    details.error_code = 'UNEXPECTED_ERROR';
  }
  // Observability must never prevent a retry or change the lease lifecycle.
  try { logger.error(details, 'Document background operation failed'); } catch { /* logger unavailable */ }
}

/** Standalone workers use JSON lines; Fastify can receive the structured object directly. */
export function jsonDocumentLogger(write: (line: string) => void = line => console.error(line)): DocumentLogger {
  return { error(details, message) { write(JSON.stringify({ ...details, message })); } };
}
