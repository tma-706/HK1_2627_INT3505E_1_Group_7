import { itemCategories, isDocumentCategory } from '@lost-found/post-rules/categories';

export function selectedCategory(category: string) {
  if (!category) return;
  const id = isDocumentCategory(category) ? 'document_other' : category;
  return itemCategories.find(item => item.id === id) ?? itemCategories.find(item => item.id === 'other');
}

export function postTitle(category: string, customTitle: string, draft?: { categoryId: string; title: string }) {
  const selected = selectedCategory(category);
  if (!selected || selected.id === 'other') return customTitle;
  return draft?.categoryId === category ? draft.title : selected.label;
}
