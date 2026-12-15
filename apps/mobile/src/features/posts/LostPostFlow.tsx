import { displayablePhoto } from '../media/photo-uri';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';
import LostTimeRange, { lostTimeLabel } from './LostTimeRange';
import type { UploadStatus } from './post-draft-api';
import { PostLocationPicker } from '../geo/PostLocationFields';
import DocumentFields from './DocumentFields';
import DocumentPhotoReview from './DocumentPhotoReview';
import SignedPreviewImage from '../../shared/ui/SignedPreviewImage';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import { useLostPost, fields } from './use-lost-post';

const photoMessages: Record<UploadStatus['status'], string> = {
  pendingUpload: 'Đang tải lên', processing: 'Đang xử lý',
  ready: 'Sẵn sàng', rejected: 'Tệp ảnh không hợp lệ', expired: 'Lượt tải lên đã hết hạn', failed: 'Xử lý ảnh thất bại',
};

export default function LostPostFlow({ token, resumeId, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; onBack: () => void; onLogin: (draftId?: string) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const {
    step, draft, busy, issue, postId, back, publish, preview, addPhotos, savePhotos,
    categoryId, changeCategory, customTitle, setCustomTitle, documentDetails, setDocumentDetails,
    location, setLocation, mapInteracting, setMapInteracting, pendingPhotos, pickingPhotos, photoCount, removePending,
    description, setDescription, range, setRange, photos, setPhotos, removePhoto, loadDraft, ready,
  } = useLostPost({ token, resumeId, onBack, onLogin, onDraftKnown });

  const photoRows = draft?.photoUploadIds.map((id, index) => {
    const photo = photos.find(value => value.uploadId === id);
    return <View style={styles.card} key={id}>
      {!isDocumentCategory(draft.categoryId) && photo && displayablePhoto(photo.previewUrl) && <SignedPreviewImage uri={photo.previewUrl}
        style={styles.photo} accessibilityLabel={`Ảnh ${index + 1}`} />}
      <Text>{`Ảnh ${index + 1} · ${photo ? photoMessages[photo.status] : 'Đang tải trạng thái'}`}</Text>
      {step === 'details' && <Button title="Gỡ ảnh" disabled={!!busy} onPress={() => removePhoto(id)} />}
    </View>;
  });

  return <Screen>
    <Header title="Báo mất" onBack={back} disabled={!!busy || pickingPhotos} />
    <ScrollView scrollEnabled={!mapInteracting} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!!busy && <View style={styles.status}><ActivityIndicator /><Text accessibilityLiveRegion="polite">{busy}</Text></View>}
      {issue && issue.field !== 'photos' && (step !== 'details' || !['title', 'categoryId'].includes(issue.field ?? '')) &&
        <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
      {issue?.unavailable ? null : issue?.unknown ? <>
        <Button title="Kiểm tra bài của tôi" onPress={() => onMyPosts()} />
      </> : step === 'complete' ? <>
        <Text style={styles.heading}>Đã lưu bài báo mất</Text>
        <Text style={styles.callout}>Chỉ bạn có thể xem bài báo mất.</Text>
        <Button title="Xem bài của tôi" onPress={() => onMyPosts(postId)} />
      </> : step === 'preview' && draft ? <>
        <Text style={styles.heading}>Xem trước</Text>
        <Text style={styles.callout}>Chỉ bạn có thể xem bài báo mất.</Text>
        <View style={styles.card}>
          <Text style={styles.label}>{draft.title}</Text>
          <Text>{draft.description}</Text>
          <Text>Từ {lostTimeLabel(new Date(draft.occurredAt))}</Text>
          <Text>Đến {lostTimeLabel(new Date(draft.occurredUntil ?? draft.occurredAt))}</Text>
          <Text>{draft.location?.kind === 'circle'
            ? `VNU Xuân Thủy · Bán kính ${draft.location.radiusM} m` : fields.location}</Text>
        </View>
        {photoRows}
        {isDocumentCategory(draft.categoryId) && draft.photoUploadIds.length > 0 && <DocumentPhotoReview token={token} ids={draft.photoUploadIds} onPhotos={setPhotos} />}
        {!ready && <Text accessibilityRole="alert" style={styles.error}>{draft.location ? fields.photoUploadIds : fields.location}</Text>}
        <Button title="Sửa thông tin" onPress={back} disabled={!!busy} />
        <Button title="Xác nhận báo mất" tone="primary" onPress={publish} disabled={!!busy || !ready} />
      </> : resumeId && !draft ? <>
        <Button title="Thử tải lại bản nháp" onPress={loadDraft} disabled={!!busy} />
      </> : <>
        <DocumentFields category={categoryId} title={customTitle} details={documentDetails} onDetails={setDocumentDetails}
          error={issue?.field === 'title' || issue?.field === 'categoryId' ? issue.message : undefined}
          onCategory={changeCategory} onTitle={setCustomTitle} disabled={!!busy} />
        <Text style={styles.label}>Mô tả</Text>
        <TextInput accessibilityLabel="Mô tả" value={description} onChangeText={setDescription}
          editable={!busy} multiline style={[styles.input, styles.multiline]} />
        {issue?.field === 'description' && <Text style={styles.error}>{issue.message}</Text>}
        <PostLocationPicker onMapInteraction={setMapInteracting} campus={sampleCampusGeo} type="lost" circle={location}
          onCircleChange={setLocation} onClear={() => setLocation(null)} disabled={!!busy} />
        <LostTimeRange range={range} onChange={setRange} disabled={!!busy} />
        <Text style={styles.label}>Ảnh tùy chọn · {photoCount}/5</Text>
        {photoRows}
        {pendingPhotos.map(({ uri, key }, index) => <View key={key} style={styles.card}>
          <Image source={{ uri }} style={styles.photo} accessibilityLabel={`Ảnh đã chọn ${index + 1}`} />
          <Text>Đã chọn · ảnh sẽ được lưu cùng bài</Text>
          <Button title="Gỡ ảnh" disabled={!!busy || pickingPhotos}
            onPress={() => removePending(key)} />
        </View>)}
        {issue?.field === 'photos' && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
        <Button title="Thêm ảnh" onPress={() => void addPhotos()} disabled={!!busy || pickingPhotos || photoCount >= 5} />
        {isDocumentCategory(categoryId) && <Button title="Lưu ảnh để che và xem trước" disabled={!!busy || pickingPhotos}
          onPress={savePhotos} />}
        {draft && isDocumentCategory(draft.categoryId) && draft.photoUploadIds.length > 0 && <DocumentPhotoReview token={token} ids={draft.photoUploadIds} onPhotos={setPhotos} />}
      </>}
    </ScrollView>
    {step === 'details' && !issue?.unavailable && !issue?.unknown && (!resumeId || draft) && <View style={styles.footer}>
      <Button title="Xem trước" tone="primary" onPress={preview} disabled={!!busy || pickingPhotos} />
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 24, gap: 12 },
  footer: { paddingHorizontal: 18, paddingVertical: 10,
    backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  heading: { color: colors.ink, fontSize: 23, fontWeight: '700' },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  input: { backgroundColor: colors.surface, borderColor: colors.outline, borderWidth: 1, borderRadius: 15, padding: 12, minHeight: 48 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  callout: { padding: 12, borderRadius: 12, backgroundColor: colors.soft, color: colors.ink },
  error: { color: colors.error, fontSize: 14 },
  card: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  photo: { height: 130, borderRadius: 8 },
});
