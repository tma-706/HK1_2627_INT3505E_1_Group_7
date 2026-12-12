import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { itemCategories, isDocumentCategory, documentDetailLimits, type DocumentDetails } from '@lost-found/post-rules/categories';
import { Button, colors } from '../../shared/ui/MobileUI';

const labels: Record<keyof DocumentDetails, string> = { holderName:'Họ tên trên giấy tờ',schoolName:'Trường / đơn vị',
  classCode:'Lớp',birthYear:'Năm sinh',dateOfBirth:'Ngày sinh (YYYY-MM-DD)',academicYear:'Niên khóa',
  documentNumber:'Mã số trên giấy tờ (tùy chọn)',issuer:'Nơi cấp',text:'Thông tin bổ sung để đối sánh' };
export default function DocumentFields({ category, onCategory, details, onDetails, disabled, postType = 'lost' }: {
  category: string; onCategory: (value: string) => void; details: DocumentDetails;
  onDetails: (value: DocumentDetails) => void; disabled: boolean; postType?: 'lost' | 'found';
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const found = postType === 'found';
  const hasDetails = Object.values(details).some(value => !!value?.trim());
  return <View style={{ gap: 8 }}>
    <Text style={{ fontWeight:'700',color:colors.ink }}>Loại đồ</Text>
    <View style={{ flexDirection:'row',flexWrap:'wrap',gap:6 }}>
      {itemCategories.map(item => <Button key={item.id} title={(category === item.id ? '✓ ' : '') + item.label}
        disabled={disabled} onPress={() => onCategory(item.id)} />)}
    </View>
    {isDocumentCategory(category) ? <>
      <Text>{found
        ? 'Thông tin trên giấy tờ sẽ được đọc từ ảnh khi bạn bấm Che ảnh. Không cần nhập lại họ tên, ngày sinh hay mã số.'
        : 'Thông tin dưới đây dùng riêng cho đối sánh, không công khai. Chỉ điền phần biết chắc; có thể để trống.'}</Text>
      {found && <Button
        title={detailsOpen ? 'Thu gọn thông tin bổ sung' : hasDetails
          ? 'Xem / sửa thông tin giấy tờ (không bắt buộc)'
          : 'Bổ sung thông tin giấy tờ (không bắt buộc)'}
        disabled={disabled} onPress={() => setDetailsOpen(open => !open)} />}
      {(!found || detailsOpen) && <>
        {found && <Text>Chỉ bổ sung phần bạn biết chắc nếu ảnh khó đọc. Các mục này dùng riêng cho đối sánh và đều có thể để trống.</Text>}
        {Object.entries(labels).map(([key,label]) => <View key={key} style={{gap:4}}>
          <Text>{label}</Text><TextInput accessibilityLabel={label} value={details[key as keyof DocumentDetails] ?? ''}
            editable={!disabled} maxLength={documentDetailLimits[key as keyof DocumentDetails]}
            onChangeText={value => onDetails({...details,[key]:value})}
            style={{borderWidth:1,borderColor:colors.border,padding:10,borderRadius:12,backgroundColor:colors.surface}} />
        </View>)}
      </>}
    </> : <Text>Đăng bài vẫn hoạt động. Gợi ý bằng ảnh cho loại đồ này đang được chuẩn bị.</Text>}
  </View>;
}
