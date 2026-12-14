export function draftText(value: unknown, min: number, max: number): value is string {
  if (typeof value !== 'string' || value.includes('\0')) return false;
  const length = [...value].length;
  return length >= min && length <= max && (min === 0 || Boolean(value.trim()));
}

// Local rules cover common contact and identifier shapes. Providers may add detections
// without receiving private notes, exact coordinates or other draft-only fields.
const sensitive = /[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}|https?:\/\/[^\s]+|(?:\+?\d[\s().-]*){8,}\d/giu;
export const maskText = (text: string) => text.replace(sensitive, '[đã che]');
export function foundPublicDescription(text: string) {
  // Older app versions submitted this sentence instead of a public description.
  return text.trim() === 'Bài báo nhặt đồ trong khuôn viên.' || !text.trim() ? '' : text;
}

export function publishableText(title: string, description: string, allowEmptyDescription = false) {
  return draftText(title, 1, 100) &&
    ((allowEmptyDescription && description === '') || draftText(description, 1, 2000)) &&
    maskText(title) === title && maskText(description) === description;
}

type WarningField = 'title' | 'description' | 'occurredAt' | 'areaId' | 'custody' | 'photos' | 'publicLocationLabel';
type PublicClues = {
  title: string; description: string; occurredAt: string; areaId: string; custody: string;
  photos: string[]; publicLocationLabel?: string | null;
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
      if (publicClues.publicLocationLabel && hasColor(publicClues.publicLocationLabel)) publicFields.push('publicLocationLabel');
      if (publicClues.photos.some(hasColor)) publicFields.push('photos');
    }
    if (publicClues.occurredAt && /\b(khi nao|luc nao|may gio|ngay nao|thoi diem)\b/.test(q)) publicFields.push('occurredAt');
    if (publicClues.publicLocationLabel && /\b(o dau|cho nao|dia diem|khu vuc nao)\b/.test(q)) publicFields.push('publicLocationLabel');
    if (publicClues.areaId && /\b(khuon vien nao|khu vuc nao|co so nao)\b/.test(q)) publicFields.push('areaId');
    if (publicClues.custody && /\b(ai dang giu|da gui|bao quan nhu the nao)\b/.test(q)) publicFields.push('custody');
    return publicFields.length ? [{ questionId: question.questionId, code: 'VERIFICATION_QUESTION_TOO_EASY', publicFields: [...new Set(publicFields)] }] : [];
  });
}
