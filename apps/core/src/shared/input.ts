import { draftText } from '@lost-found/post-rules/text';
import { OperationError } from './operation-error.js';

export function bodyRecord(value: unknown, fields: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OperationError(400);
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => !fields.includes(key))) throw new OperationError(400);
  return record;
}

export function requiredText(value: unknown, field: string, min: number, max: number) {
  if (!draftText(value, min, max)) throw new OperationError(400, field, 'INVALID_LENGTH');
  return value;
}
