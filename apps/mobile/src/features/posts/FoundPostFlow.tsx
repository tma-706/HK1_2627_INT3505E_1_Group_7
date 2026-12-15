import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { imageFailure } from '../media/image-upload';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';
import { FeedPostDetails } from '../discovery/PostDetail';
import { DateTimeFields } from './LostTimeRange';
import { PostLocationPicker } from '../geo/PostLocationFields';
import VerificationQuestionEditor from './VerificationQuestionEditor';
import DocumentFields from './DocumentFields';
import DocumentPhotoReview from './DocumentPhotoReview';
import { isDocumentCategory } from '@lost-found/post-rules/categories';
import { useFoundPost, fieldMessages } from './use-found-post';

const clueLabels = { title: 'tiêu đề', description: 'mô tả', occurredAt: 'thời gian', areaId: 'khu vực', publicLocationLabel: 'địa điểm hiển thị',
  photos: 'ảnh', custody: 'cách bảo quản' };

export default function FoundPostFlow({ token, resumeId, resumeQuestions, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; resumeQuestions?: boolean; onBack: () => void;
  onLogin: (draftId?: string, editQuestions?: boolean) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const {
    step, draft, busy, issue, postId, back, publish, preview, addPhotos, savePhotos,
    categoryId, changeCategory, customTitle, setCustomTitle, documentDetails, setDocumentDetails,
    location, setLocation, mapInteracting, setMapInteracting, pendingPhotos, pickingPhotos, photoCount, removePending,
    privateNote, setPrivateNote, publicLocationLabel, setPublicLocationLabel, occurredAt, setOccurredAt,
    statuses, setStatuses, omitPhoto, review, previewPhotos, readyToPublish, textEdit, setTextEdit, saveTextMask,
    continueToQuestions, loadOriginalText, denyDraft, loginForQuestions,
  } = useFoundPost({ token, resumeId, resumeQuestions, onBack, onLogin, onDraftKnown });

  function input(label: string, field: string, value: string, change: (text: string) => void, multiline = false, hint?: string) {
    return <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {hint && <Text style={styles.hint}>{hint}</Text>}
      <TextInput accessibilityLabel={label} editable={!busy} style={[styles.input, multiline && styles.multiline]}
        value={value} multiline={multiline} onChangeText={change} />
      {issue?.field === field && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
    </View>;
  }

  const actions = !issue?.denied && !issue?.unknown;
  const hasLegacyPublicDescription = Boolean(draft?.description.trim());
  return <Screen>
    <Header title={step === 'complete' ? 'Đã đăng bài' : step === 'preview' ? 'Xem trước' : 'Đăng bài nhặt'}
      onBack={back} disabled={busy || pickingPhotos} />
    <ScrollView scrollEnabled={!mapInteracting} contentContainerStyle={step === 'preview' ? styles.previewBody : styles.body} keyboardShouldPersistTaps="handled">
      {busy && <ActivityIndicator accessibilityLabel="Đang xử lý" color={colors.accent} />}
      {issue && !(step === 'details' && ['photos', 'title', 'categoryId'].includes(issue.field ?? '')) &&
        <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
      {issue?.loginRequired && <Button title="Đăng nhập lại" onPress={loginForQuestions} />}
      {issue?.unknown && <Button title="Kiểm tra Bài viết của tôi" onPress={() => onMyPosts()} />}
      {actions && step === 'details' && <>
        <Text style={styles.step}>1. Thông tin</Text>
        <DocumentFields category={categoryId} title={customTitle} details={documentDetails} onDetails={setDocumentDetails}
          error={issue?.field === 'title' || issue?.field === 'categoryId' ? issue.message : undefined}
          onCategory={changeCategory} onTitle={setCustomTitle} disabled={busy} postType="found" />
        {input('Mô tả', 'privateNote', privateNote, setPrivateNote, true, 'Thông tin này không được công khai.')}
        <Text style={styles.label}>Điểm nhặt</Text>
        <PostLocationPicker onMapInteraction={setMapInteracting} campus={sampleCampusGeo} type="found" point={location?.point}
          onPointChange={point => setLocation({ kind: 'point', point })} disabled={busy} />
        {input('Địa điểm hiển thị', 'publicLocationLabel', publicLocationLabel, setPublicLocationLabel)}
        {location && <Button title="Bỏ điểm nhặt" tone="plain" disabled={busy} onPress={() => setLocation(null)} />}
        <Text style={styles.label}>Thời điểm nhặt</Text>
        <DateTimeFields value={occurredAt} onChange={setOccurredAt} label="nhặt đồ" showLabel={false} disabled={busy} />
        <Text style={styles.label}>Ảnh đồ nhặt · {photoCount}/5</Text>
        {draft?.photoUploadIds.map((id, index) => <View key={id} style={styles.row}>
          <Text>Ảnh {index + 1}</Text><Button title="Bỏ ảnh" disabled={busy} onPress={() => omitPhoto(id)} />
        </View>)}
        {pendingPhotos.map(({ uri, key }, index) => <View key={key} style={styles.card}>
          <Image source={{ uri }} style={styles.photo} accessibilityLabel={`Ảnh đã chọn ${index + 1}`} />
          <Button title="Bỏ ảnh" disabled={busy || pickingPhotos}
            onPress={() => removePending(key)} />
        </View>)}
        {issue?.field === 'photos' && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
        {photoCount === 0 && <Text style={styles.hint}>Cần ít nhất một ảnh để đăng bài.</Text>}
        <Button title="Thêm ảnh" disabled={busy || pickingPhotos || photoCount >= 5} onPress={() => void addPhotos()} />
        {isDocumentCategory(categoryId) && <Button title="Lưu ảnh để che và xem trước" disabled={busy || pickingPhotos}
          onPress={savePhotos} />}
        {draft && isDocumentCategory(draft.categoryId) && <DocumentPhotoReview token={token} ids={draft.photoUploadIds} onPhotos={setStatuses} />}
      </>}
      {actions && step === 'questions' && draft && <>
        <Text style={styles.step}>2. Xác minh</Text>
        <VerificationQuestionEditor key={draft.draftId} token={token} target={{ kind: 'draft', id: draft.draftId }}
          initial={draft.verificationQuestions} onSaved={preview} disabled={busy}
          onLogin={() => onLogin(draft.draftId, true)} onDenied={denyDraft} />
      </>}
      {actions && step === 'preview' && review && draft && <>
        {isDocumentCategory(draft.categoryId) && <DocumentPhotoReview token={token} ids={draft.photoUploadIds} onPhotos={setStatuses} />}
        <FeedPostDetails type="found" title={review.titlePreview} areaId={draft.areaId} publicLocationLabel={review.publicLocationLabelPreview ?? undefined} occurredAt={draft.occurredAt}
          photos={previewPhotos} />
        {draft.photoUploadIds.length === 0 && <Text accessibilityRole="alert" style={styles.error}>
          Cần ít nhất một ảnh để đăng bài.
        </Text>}
        {!review.publishable && !textEdit && <>
          <Text style={styles.error}>Văn bản cần được che trước khi đăng.</Text>
          <Button title="Che nội dung cần thiết" disabled={busy} onPress={() =>
            setTextEdit({ titlePreview: review.titlePreview, descriptionPreview: review.descriptionPreview, publicLocationLabelPreview: review.publicLocationLabelPreview })} />
        </>}
        {review.verificationQuestionWarnings?.map(warning => <View key={warning.questionId} style={styles.field}>
          <Text accessibilityRole="alert" style={styles.info}>
            Câu hỏi “{draft.verificationQuestions.find(question => question.questionId === warning.questionId)?.text}”
            có thể quá dễ vì liên quan đến {warning.publicFields.map(field => clueLabels[field]).join(', ')} công khai.
          </Text>
        </View>)}
        {statuses.map((photo, index) => photo.status !== 'ready' && <View key={photo.uploadId} style={styles.field}>
          <Text>Ảnh {index + 1} · {photo.status === 'processing' || photo.status === 'pendingUpload'
            ? 'Đang xử lý' : imageFailure(photo.status)}</Text>
          <Button title="Bỏ ảnh" disabled={busy} onPress={() => omitPhoto(photo.uploadId)} />
        </View>)}
        {textEdit && <>
          <Button title="Xem nội dung gốc để sửa" disabled={busy} onPress={loadOriginalText} />
          {input('Địa điểm hiển thị đã che', 'publicLocationLabelPreview', textEdit.publicLocationLabelPreview ?? '', value => setTextEdit({ ...textEdit, publicLocationLabelPreview: value }))}
          {input('Tiêu đề đã che', 'titlePreview', textEdit.titlePreview, value => setTextEdit({ ...textEdit, titlePreview: value }))}
          {hasLegacyPublicDescription && input('Mô tả đã che', 'descriptionPreview', textEdit.descriptionPreview,
            value => setTextEdit({ ...textEdit, descriptionPreview: value }), true)}
          <Button title="Lưu bản che" disabled={busy} onPress={saveTextMask} />
        </>}
        {!draft.areaId && <Text style={styles.error}>{fieldMessages.location}</Text>}
      </>}
      {step === 'complete' && <>
        <Text>Bài báo nhặt đã được đăng.</Text>
        <Button tone="primary" title="Xem bài của tôi" onPress={() => onMyPosts(postId)} />
      </>}
    </ScrollView>
    {actions && step === 'preview' && <View style={styles.previewFooter}>
      <Button tone="primary" title="Đăng bài" disabled={busy || !readyToPublish} onPress={publish} />
    </View>}
    {actions && step === 'details' && <View style={styles.footer}>
      <Button tone="primary" title="Tiếp tục" disabled={busy || pickingPhotos} onPress={continueToQuestions} />
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  heading: { color: colors.ink, fontWeight: '700', fontSize: 20 },
  previewBody: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 24, gap: 14 },
  previewFooter: { paddingHorizontal: 18, paddingVertical: 12, backgroundColor: colors.surface,
    borderTopWidth: 1, borderColor: colors.border },
  body: { padding: 20, paddingBottom: 24, gap: 14 },
  footer: { paddingHorizontal: 18, paddingVertical: 10,
    backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  step: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  field: { gap: 6 },
  label: { fontWeight: '700', color: colors.ink },
  input: { paddingHorizontal: 12, paddingVertical: 10, borderColor: colors.outline, borderWidth: 1, borderRadius: 15, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: 13 },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  error: { color: colors.error },
  info: { backgroundColor: colors.soft, color: colors.ink, padding: 12, borderRadius: 8 },
  card: { backgroundColor: colors.surface, borderRadius: 19, padding: 16, gap: 8 },
  photo: { width: '100%', height: 160, borderRadius: 8 },
});
