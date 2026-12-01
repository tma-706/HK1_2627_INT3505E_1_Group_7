import { sampleCampusGeo, validatePostLocation, type PostLocation } from './campus-geo.js';

export type DraftType = 'lost' | 'found';
export type Custody = 'heldByFinder' | 'handedToAuthorities';
export type DraftFields = {
  type: DraftType;
  title: string;
  description: string;
  category_id: string;
  occurred_at: Date;
  custody: Custody | null;
  private_note: string | null;
  location: PostLocation | null;
  area_id: string | null;
  photo_ids: string[];
};
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;

export class DraftError extends Error {
  constructor(readonly status: ErrorStatus, readonly field?: string, readonly code?: string,
    readonly retryAfter?: number) {
    super('Post draft operation did not complete');
  }
}

export function bodyRecord(value: unknown, fields: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DraftError(400);
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => !fields.includes(key))) throw new DraftError(400);
  return record;
}

export function draftText(value: unknown, min: number, max: number): value is string {
  if (typeof value !== 'string' || value.includes('\0')) return false;
  const length = [...value].length;
  return length >= min && length <= max && (min === 0 || Boolean(value.trim()));
}

export function requiredText(value: unknown, field: string, min: number, max: number) {
  if (!draftText(value, min, max)) throw new DraftError(400, field, 'INVALID_LENGTH');
  return value;
}

export function verificationTexts(body: unknown) {
  const submitted = bodyRecord(body, ['questions']).questions;
  if (!Array.isArray(submitted) || submitted.length < 1 || submitted.length > 3) {
    throw new DraftError(400, 'questions', 'INVALID_COUNT');
  }
  return submitted.map(value => requiredText(value, 'questions', 10, 200));
}

function draftDate(value: unknown) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return;
  const calendar = value.slice(0, 10);
  const midnight = new Date(calendar + 'T00:00:00Z');
  const at = new Date(value);
  if (Number.isFinite(+midnight) && Number.isFinite(+at) && midnight.toISOString().slice(0, 10) === calendar) return at;
}

const fields = ['title', 'description', 'categoryId', 'occurredAt', 'custody', 'privateNote', 'location', 'photoUploadIds'];

export function draftFields(value: unknown, prior?: DraftFields): DraftFields {
  const body = bodyRecord(value, prior ? fields : ['type', ...fields]);
  if (prior && !Object.keys(body).length) throw new DraftError(400);
  const type = prior?.type ?? body.type;
  if (type !== 'found' && type !== 'lost') throw new DraftError(400);
  const title = requiredText(body.title ?? (body.title === undefined ? prior?.title : null), 'title', 5, 100);
  const description = requiredText(body.description ?? (body.description === undefined ? prior?.description : null), 'description', 20, 2000);
  const category = body.categoryId === undefined ? prior?.category_id ?? 'uncategorized' : body.categoryId;
  const category_id = requiredText(category, 'categoryId', 1, 256);
  const occurred_at = body.occurredAt === undefined ? prior?.occurred_at : draftDate(body.occurredAt);
  if (!occurred_at || !Number.isFinite(+occurred_at)) throw new DraftError(400, 'occurredAt', 'INVALID_DATE');

  const custody = body.custody === undefined ? prior?.custody ?? null : body.custody;
  if ((type === 'found' && custody !== 'heldByFinder' && custody !== 'handedToAuthorities') ||
      (type === 'lost' && (body.custody !== undefined || body.privateNote !== undefined))) throw new DraftError(400);
  const note = body.privateNote === undefined ? prior?.private_note ?? null : body.privateNote;
  if (note !== null && !draftText(note, 0, 1000)) throw new DraftError(400, 'privateNote', 'INVALID_LENGTH');

  const photo_ids = body.photoUploadIds === undefined ? prior?.photo_ids ?? [] : body.photoUploadIds;
  if (!Array.isArray(photo_ids) || photo_ids.length > 5 || new Set(photo_ids).size !== photo_ids.length ||
      photo_ids.some(id => typeof id !== 'string' || !id.length)) throw new DraftError(400, 'photoUploadIds', 'INVALID_PHOTOS');
  const location = body.location === undefined ? prior?.location ?? null : body.location;
  if (!prior && body.location === null) throw new DraftError(400, 'location', 'INVALID_LOCATION');
  const validated = location === null ? null : validatePostLocation(type, location, sampleCampusGeo);
  if (validated === undefined) {
    const candidates = location && typeof location === 'object' ? location as Record<string, unknown> : {};
    const point = candidates[type === 'found' ? 'point' : 'center'];
    const position = point && typeof point === 'object' ? point as Record<string, unknown> : {};
    if (candidates.kind !== (type === 'found' ? 'point' : 'circle') ||
        Object.keys(candidates).length !== (type === 'found' ? 2 : 3) || Object.keys(position).length !== 2 ||
        typeof position.latitude !== 'number' || typeof position.longitude !== 'number' ||
        (type === 'lost' && typeof candidates.radiusM !== 'number')) {
      throw new DraftError(400, 'location', 'INVALID_LOCATION');
    }
    throw new DraftError(422, 'location', 'LOCATION_OUTSIDE_SERVICE_AREA');
  }
  return { type, title, description, category_id, occurred_at, custody: custody as Custody | null,
    private_note: note, location: validated?.location ?? null, area_id: validated?.areaId ?? null, photo_ids };
}

// Local rules cover common contact and identifier shapes. Providers may add detections
// without receiving private notes, exact coordinates or other draft-only fields.
const sensitive = /[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}|https?:\/\/[^\s]+|(?:\+?\d[\s().-]*){8,}\d/giu;
export const maskText = (text: string) => text.replace(sensitive, '[đã che]');
export function publishableText(title: string, description: string) {
  return draftText(title, 5, 100) && draftText(description, 20, 2000) &&
    maskText(title) === title && maskText(description) === description;
}

type WarningField = 'title' | 'description' | 'occurredAt' | 'areaId' | 'custody' | 'photos';
type PublicClues = {
  title: string; description: string; occurredAt: string; areaId: string; custody: string;
  photos: string[];
};
export type Question = { questionId: string; text: string };
function words(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/[^\p{L}\d ]/gu, ' ');
}
export function questionWarnings(questions: Question[], publicClues: PublicClues) {
  const color = /(?:^|[^\p{L}])(xanh|đỏ|vàng|đen|trắng|tím|hồng|nâu|xám|cam|bạc)(?=$|[^\p{L}])/iu;
  const hasColor = (value: string) => color.test(value.normalize('NFC'));
  return questions.flatMap(question => {
    const q = words(question.text);
    const publicFields: WarningField[] = [];
    if (/\bmau\b/.test(q) && !/\b(trong|ben trong|noi that)\b/.test(q)) {
      if (hasColor(publicClues.title)) publicFields.push('title');
      if (hasColor(publicClues.description)) publicFields.push('description');
      if (publicClues.photos.some(hasColor)) publicFields.push('photos');
    }
    if (publicClues.occurredAt && /\b(khi nao|luc nao|may gio|ngay nao|thoi diem)\b/.test(q)) publicFields.push('occurredAt');
    if (publicClues.areaId && /\b(khuon vien nao|khu vuc nao|co so nao)\b/.test(q)) publicFields.push('areaId');
    if (publicClues.custody && /\b(ai dang giu|da gui|bao quan nhu the nao)\b/.test(q)) publicFields.push('custody');
    return publicFields.length ? [{ questionId: question.questionId, code: 'VERIFICATION_QUESTION_TOO_EASY', publicFields }] : [];
  });
}
