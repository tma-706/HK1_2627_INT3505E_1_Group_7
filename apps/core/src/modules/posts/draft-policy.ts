import { sampleCampusGeo, validatePostLocation, type PostLocation } from '@lost-found/post-rules/geo';
import { draftText, foundPublicDescription } from '@lost-found/post-rules/text';
import { isDocumentCategory, validDocumentDetails, type DocumentDetails } from '@lost-found/post-rules/categories';
import { OperationError } from '../../shared/operation-error.js';
import { bodyRecord, requiredText } from '../../shared/input.js';

export { draftText, maskText, publishableText, questionWarnings, type Question } from '@lost-found/post-rules/text';

export type DraftType = 'lost' | 'found';
export type Custody = 'heldByFinder' | 'handedToAuthorities';

export function publicDescription(value: unknown, field: string, type: DraftType) {
  const text = requiredText(value, field, type === 'found' ? 0 : 1, 2000);
  return type === 'found' ? foundPublicDescription(text) : text;
}

export type DraftFields = {
  type: DraftType;
  title: string;
  description: string;
  category_id: string;
  document_details?: DocumentDetails;
  occurred_at: Date;
  occurred_until: Date | null;
  custody: Custody | null;
  private_note: string | null;
  public_location_label: string | null;
  location: PostLocation | null;
  area_id: string | null;
  photo_ids: string[];
};

export function verificationTexts(body: unknown) {
  const submitted = bodyRecord(body, ['questions']).questions;
  if (!Array.isArray(submitted) || submitted.length < 1 || submitted.length > 3) {
    throw new OperationError(400, 'questions', 'INVALID_COUNT');
  }
  return submitted.map(value => requiredText(value, 'questions', 1, 200));
}

function draftDate(value: unknown) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return;
  const calendar = value.slice(0, 10);
  const midnight = new Date(calendar + 'T00:00:00Z');
  const at = new Date(value);
  if (Number.isFinite(+midnight) && Number.isFinite(+at) && midnight.toISOString().slice(0, 10) === calendar) return at;
}

const fields = ['title', 'description', 'categoryId', 'documentDetails', 'occurredAt', 'occurredUntil', 'custody', 'privateNote', 'publicLocationLabel', 'location', 'photoUploadIds'];

export function draftFields(value: unknown, prior?: DraftFields): DraftFields {
  const body = bodyRecord(value, prior ? fields : ['type', ...fields]);
  if (prior && !Object.keys(body).length) throw new OperationError(400);
  const type = prior?.type ?? body.type;
  if (type !== 'found' && type !== 'lost') throw new OperationError(400);
  const title = requiredText(body.title ?? (body.title === undefined ? prior?.title : null), 'title', 1, 100);
  const description = publicDescription(
    body.description === undefined ? prior?.description ?? (type === 'found' ? '' : undefined) : body.description,
    'description', type,
  );
  const category = body.categoryId === undefined ? prior?.category_id ?? 'uncategorized' : body.categoryId;
  const category_id = requiredText(category, 'categoryId', 1, 256);
  const documentDetails = body.documentDetails === undefined ? prior?.document_details ?? {} : body.documentDetails;
  if (!validDocumentDetails(documentDetails)) throw new OperationError(400, 'documentDetails', 'INVALID_DOCUMENT_DETAILS');
  const document_details = isDocumentCategory(category_id) ? documentDetails : {};
  const occurred_at = body.occurredAt === undefined ? prior?.occurred_at : draftDate(body.occurredAt);
  if (!occurred_at || !Number.isFinite(+occurred_at)) throw new OperationError(400, 'occurredAt', 'INVALID_DATE');

  const occurred_until = body.occurredUntil === undefined ? prior?.occurred_until ?? null : draftDate(body.occurredUntil);
  if (body.occurredUntil !== undefined && (type !== 'lost' || !occurred_until) ||
      occurred_until && occurred_until < occurred_at) {
    throw new OperationError(400, 'occurredUntil', 'INVALID_DATE_RANGE');
  }

  const custody = body.custody === undefined ? prior?.custody ?? null : body.custody;
  if ((type === 'found' && custody !== 'heldByFinder' && custody !== 'handedToAuthorities') ||
      (type === 'lost' && (body.custody !== undefined || body.privateNote !== undefined))) throw new OperationError(400);
  const note = body.privateNote === undefined ? prior?.private_note ?? null : body.privateNote;
  if (note !== null && !draftText(note, 0, 1000)) throw new OperationError(400, 'privateNote', 'INVALID_LENGTH');

  const rawLabel = body.publicLocationLabel === undefined ? prior?.public_location_label ?? null : body.publicLocationLabel;
  if (type === 'lost' && body.publicLocationLabel !== undefined) throw new OperationError(400, 'publicLocationLabel');
  if (rawLabel !== null && typeof rawLabel !== 'string') throw new OperationError(400, 'publicLocationLabel');
  const public_location_label = typeof rawLabel === 'string' ? rawLabel.trim() || null : null;
  if (public_location_label !== null && !draftText(public_location_label, 1, 100)) throw new OperationError(400, 'publicLocationLabel', 'INVALID_LENGTH');

  const photo_ids = body.photoUploadIds === undefined ? prior?.photo_ids ?? [] : body.photoUploadIds;
  if (!Array.isArray(photo_ids) || photo_ids.length > 5 || new Set(photo_ids).size !== photo_ids.length ||
      photo_ids.some(id => typeof id !== 'string' || !id.length)) throw new OperationError(400, 'photoUploadIds', 'INVALID_PHOTOS');
  const location = body.location;
  if (!prior && body.location === null) throw new OperationError(400, 'location', 'INVALID_LOCATION');
  const validated = location == null ? null : validatePostLocation(type, location, sampleCampusGeo);
  if (validated === undefined) {
    const candidates = location && typeof location === 'object' ? location as Record<string, unknown> : {};
    const point = candidates[type === 'found' ? 'point' : 'center'];
    const position = point && typeof point === 'object' ? point as Record<string, unknown> : {};
    if (candidates.kind !== (type === 'found' ? 'point' : 'circle') ||
        Object.keys(candidates).length !== (type === 'found' ? 2 : 3) || Object.keys(position).length !== 2 ||
        typeof position.latitude !== 'number' || typeof position.longitude !== 'number' ||
        (type === 'lost' && typeof candidates.radiusM !== 'number')) {
      throw new OperationError(400, 'location', 'INVALID_LOCATION');
    }
    throw new OperationError(422, 'location', 'LOCATION_OUTSIDE_SERVICE_AREA');
  }
  return { type, title, description, category_id, document_details, occurred_at, occurred_until: occurred_until ?? null, custody: custody as Custody | null,
    private_note: note, public_location_label,
    location: location === undefined ? prior?.location ?? null : validated?.location ?? null,
    area_id: location === undefined ? prior?.area_id ?? null : validated?.areaId ?? null, photo_ids };
}
