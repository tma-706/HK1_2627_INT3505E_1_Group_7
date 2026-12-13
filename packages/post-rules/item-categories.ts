/** Public catalog and pure rules; Core is authoritative for routing. */
export const itemCategories = [
  { id: 'student_card', label: 'Thẻ sinh viên / học sinh', strategy: 'document_fuzzy' },
  { id: 'identity_document', label: 'CCCD / giấy tờ định danh', strategy: 'document_fuzzy' },
  { id: 'driving_license', label: 'Giấy phép lái xe', strategy: 'document_fuzzy' },
  { id: 'passport', label: 'Hộ chiếu', strategy: 'document_fuzzy' },
  { id: 'bank_card', label: 'Thẻ ngân hàng', strategy: 'document_fuzzy' },
  { id: 'membership_card', label: 'Thẻ thành viên / nhân viên', strategy: 'document_fuzzy' },
  { id: 'document_other', label: 'Giấy tờ / thẻ định danh khác', strategy: 'document_fuzzy' },
  { id: 'backpack', label: 'Balo / túi', strategy: 'semantic' },
  { id: 'wallet', label: 'Ví', strategy: 'semantic' },
  { id: 'phone', label: 'Điện thoại', strategy: 'semantic' },
  { id: 'keys', label: 'Chìa khóa', strategy: 'semantic' },
  { id: 'other', label: 'Đồ vật khác', strategy: 'semantic' },
] as const;
export const documentCategoryIds = itemCategories.filter(item => item.strategy === 'document_fuzzy').map(item => item.id);
export const isDocumentCategory = (id: string) => documentCategoryIds.some(categoryId => categoryId === id);
export const documentDetailLimits = {
  holderName: 100, schoolName: 160, classCode: 40, birthYear: 4,
  dateOfBirth: 10, academicYear: 40, documentNumber: 100, issuer: 160, text: 2000,
} as const;
export type DocumentDetails = Partial<Record<keyof typeof documentDetailLimits, string>>;
export function validDocumentDetails(value: unknown): value is DocumentDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, text]) => {
    if (!Object.hasOwn(documentDetailLimits, key) || typeof text !== 'string' || text.includes('\0') ||
        [...text].length > documentDetailLimits[key as keyof DocumentDetails]) return false;
    if (key === 'birthYear' && text && !/^(19|20)\d{2}$/.test(text)) return false;
    if (key === 'dateOfBirth' && text) {
      const date = new Date(text + 'T00:00:00Z');
      return /^\d{4}-\d\d-\d\d$/.test(text) && Number.isFinite(+date) && date.toISOString().slice(0, 10) === text;
    }
    return true;
  });
}
