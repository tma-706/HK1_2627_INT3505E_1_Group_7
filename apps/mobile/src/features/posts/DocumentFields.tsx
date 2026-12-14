import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { itemCategories, isDocumentCategory, documentDetailLimits, type DocumentDetails } from '@lost-found/post-rules/categories';
import { colors, Icon } from '../../shared/ui/MobileUI';

const labels: Record<keyof DocumentDetails, string> = {
  holderName: 'Họ tên trên giấy tờ', schoolName: 'Trường / đơn vị', classCode: 'Lớp', birthYear: 'Năm sinh',
  dateOfBirth: 'Ngày sinh (YYYY-MM-DD)', academicYear: 'Niên khóa', documentNumber: 'Mã số trên giấy tờ',
  issuer: 'Nơi cấp', text: 'Thông tin bổ sung để đối sánh',
};

function selectedCategory(category: string) {
  if (!category) return;
  const id = isDocumentCategory(category) ? 'document_other' : category;
  return itemCategories.find(item => item.id === id) ?? itemCategories.find(item => item.id === 'other');
}

export function postTitle(category: string, customTitle: string, draft?: { categoryId: string; title: string }) {
  const selected = selectedCategory(category);
  if (!selected || selected.id === 'other') return customTitle;
  return draft?.categoryId === category ? draft.title : selected.label;
}

export default function DocumentFields({ category, onCategory, title, onTitle, error, details, onDetails, disabled, postType = 'lost' }: {
  category: string; onCategory: (value: string) => void; title: string; onTitle: (value: string) => void; error?: string;
  details: DocumentDetails; onDetails: (value: DocumentDetails) => void; disabled: boolean; postType?: 'lost' | 'found';
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const selected = selectedCategory(category);
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Loại đồ vật</Text>
    <View accessibilityRole="radiogroup" style={styles.options}>
      {itemCategories.map((item, index) => {
        const checked = selected?.id === item.id;
        return <View key={item.id} style={[styles.cell, index % 2 === 0 && styles.leftCell]}>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked, disabled }} disabled={disabled}
            onPress={() => {
              if (checked) return;
              setDetailsOpen(false);
              onCategory(item.id);
            }}
            style={({ pressed }) => [styles.option, checked && styles.selected, (pressed || disabled) && styles.dimmed]}>
            <Text style={[styles.optionLabel, checked && styles.selectedLabel]}>{item.label}</Text>
            <View style={[styles.radio, checked && styles.selectedRadio]}>
              {checked && <View style={styles.radioDot} />}
            </View>
          </Pressable>
        </View>;
      })}
    </View>
    {selected?.id === 'other' && <TextInput accessibilityLabel="Tiêu đề" value={title} onChangeText={onTitle}
      editable={!disabled} maxLength={100} placeholder="Bình nước" placeholderTextColor={colors.muted}
      style={styles.input} />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {selected?.id === 'document_other' && <View style={styles.document}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: detailsOpen, disabled }} disabled={disabled}
        onPress={() => setDetailsOpen(open => !open)} style={styles.disclosure}>
        <View style={styles.disclosureCopy}>
          <Text style={styles.label}>Thông tin trên thẻ/giấy tờ</Text>
          <Text style={styles.hint}>Không bắt buộc · Giúp tìm tin phù hợp</Text>
        </View>
        <View style={detailsOpen ? styles.chevronUp : styles.chevronDown}><Icon name="next" color={colors.accent} size={18} /></View>
      </Pressable>
      {detailsOpen && <View style={styles.detailFields}>
        {postType === 'found' && <Text style={styles.hint}>Khi bạn che ảnh, hệ thống sẽ đọc thông tin trên giấy tờ. Bạn có thể bổ sung nếu ảnh khó đọc.</Text>}
        {Object.entries(labels).map(([key, label]) => {
          const field = key as keyof DocumentDetails;
          return <View key={field} style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            <TextInput accessibilityLabel={label} value={details[field] ?? ''} editable={!disabled}
              maxLength={documentDetailLimits[field]} onChangeText={value => onDetails({ ...details, [field]: value })} style={styles.input} />
          </View>;
        })}
      </View>}
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 14, gap: 12 },
  heading: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  options: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  cell: { width: '50%' },
  leftCell: { paddingRight: 8 },
  option: { minHeight: 48, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1,
    borderColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  selected: { borderColor: colors.accent, backgroundColor: colors.paper },
  dimmed: { opacity: 0.6 },
  optionLabel: { color: colors.ink, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  selectedLabel: { color: colors.accent, fontWeight: '700' },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.muted,
    alignItems: 'center', justifyContent: 'center' },
  selectedRadio: { borderColor: colors.accent },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  field: { gap: 5 },
  label: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 11, paddingVertical: 9,
    borderRadius: 10, backgroundColor: colors.surface, color: colors.ink },
  error: { color: colors.error },
  document: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 4 },
  disclosure: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  disclosureCopy: { flex: 1, gap: 2 },
  chevronUp: { transform: [{ rotate: '-90deg' }] },
  chevronDown: { transform: [{ rotate: '90deg' }] },
  hint: { color: colors.muted, fontSize: 13 },
  detailFields: { gap: 10, paddingTop: 8 },
});
