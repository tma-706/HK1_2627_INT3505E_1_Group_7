import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Button, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { sampleCampusGeo } from '../core/src/modules/posts/campus-geo';
import { PostLocationPicker } from './geo/PostLocationFields';
import VerificationQuestionEditor from './VerificationQuestionEditor';
import { foundPostApi, FoundPostError, type Draft, type FoundInput, type Region, type Review, type UploadStatus } from './found-post-api';

type Step = 'details' | 'location' | 'questions' | 'preview' | 'complete';
type SessionApi = ReturnType<typeof foundPostApi>;
type Issue = { message: string; field?: string; unknown?: boolean; denied?: boolean; loginRequired?: boolean };
const fieldMessages: Record<string, string> = {
  title: 'Nhập tiêu đề từ 5 đến 100 ký tự.',
  description: 'Nhập mô tả từ 20 đến 2.000 ký tự.',
  privateNote: 'Ghi chú riêng tối đa 1.000 ký tự.',
  occurredAt: 'Nhập ngày giờ theo mẫu YYYY-MM-DD HH:mm.',
  location: 'Chọn điểm nhặt trong khuôn viên trước khi đăng.',
  verificationQuestions: 'Thêm 1–3 câu hỏi xác minh hợp lệ.',
  questions: 'Nhập từ 1 đến 3 câu, mỗi câu 10–200 ký tự.',
  textReviewId: 'Hoàn tất che văn bản trước khi đăng.',
  photoUploadIds: 'Ảnh chưa sẵn sàng. Hãy kiểm tra hoặc bỏ ảnh đó.',
};
const clueLabels = { title: 'tiêu đề', description: 'mô tả', occurredAt: 'thời gian', areaId: 'khu vực',
  photos: 'ảnh', custody: 'cách bảo quản' };

function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Request cancelled');
}

function dateField(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

export default function FoundPostFlow({ token, resumeId, resumeQuestions, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; resumeQuestions?: boolean; onBack: () => void;
  onLogin: (draftId?: string, editQuestions?: boolean) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [privateNote, setPrivateNote] = useState('');
  const [occurredAt, setOccurredAt] = useState(() => dateField(new Date()));
  const [custody, setCustody] = useState<FoundInput['custody']>('heldByFinder');
  const [location, setLocation] = useState<NonNullable<FoundInput['location']> | null>(null);
  const [focusQuestionId, setFocusQuestionId] = useState<string>();
  const [statuses, setStatuses] = useState<UploadStatus[]>([]);
  const [review, setReview] = useState<Review>();
  const [textEdit, setTextEdit] = useState<{ titlePreview: string; descriptionPreview: string }>();
  const [photoEdit, setPhotoEdit] = useState<UploadStatus>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const [postId, setPostId] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const knownDraft = useRef(resumeId);
  const uploadKeys = useRef(new Map<string, string>());
  const verifyBeforeWrite = useRef(false);

  function remember(value: Draft) {
    knownDraft.current = value.draftId;
    onDraftKnown(value.draftId);
    setDraft(value);
  }

  function denyDraft(status: 401 | 403 | 404) {
    if (status !== 401) knownDraft.current = undefined;
    setDraft(undefined);
    setReview(undefined);
    setTextEdit(undefined);
    setPhotoEdit(undefined);
    setStatuses([]);
    setTitle('');
    setDescription('');
    setPrivateNote('');
    setLocation(null);
    setIssue({ denied: true, loginRequired: status === 401, message: status === 401 ? 'Phiên đã hết hạn.'
      : status === 403 ? 'Bạn không có quyền thao tác.' : 'Bản nháp không khả dụng.' });
  }

  function run(action: (api: SessionApi, signal: AbortSignal) => Promise<void>, publishing = false) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setIssue(undefined);
    setNotice('');
    const wait = setTimeout(() => {
      if (active.current !== controller) return;
      active.current = null;
      controller.abort();
      setBusy(false);
      if (publishing) {
        setIssue({ unknown: true, message: 'Chưa rõ kết quả đăng. Kiểm tra tab Bài nhặt trong Bài viết của tôi.' });
      } else {
        verifyBeforeWrite.current = true;
        setIssue({ message: 'Chưa xác nhận được kết quả. Hãy thử lại.' });
      }
    }, 45_000);
    void action(foundPostApi(token, controller.signal), controller.signal).catch((error: unknown) => {
      if (active.current !== controller) return;
      const status = error instanceof FoundPostError ? error.status : 0;
      if (status === 401) { onLogin(knownDraft.current); return; }
      if (status === 403 || status === 404) {
        denyDraft(status);
        return;
      }
      if (publishing && (status === 0 || status === 409 || status >= 500)) {
        setIssue({ unknown: true, message: 'Chưa rõ kết quả đăng. Kiểm tra tab Bài nhặt trong Bài viết của tôi.' });
        return;
      }
      if (status === 0 || status >= 500 || status === 409) verifyBeforeWrite.current = true;
      const field = error instanceof FoundPostError ? error.field : undefined;
      setIssue({ field, message: (field && fieldMessages[field]) || (error instanceof FoundPostError && status < 500
        ? error.message : 'Chưa xác nhận được kết quả. Hãy thử lại.') });
    }).finally(() => {
      clearTimeout(wait);
      if (active.current === controller) { active.current = null; setBusy(false); }
    });
  }

  useEffect(() => {
    if (resumeId) run(async (api, signal) => {
      const saved = await api.draft(resumeId);
      checkActive(signal);
      remember(saved);
      setTitle(saved.title);
      setDescription(saved.description);
      setPrivateNote(saved.privateNote ?? '');
      setOccurredAt(dateField(new Date(saved.occurredAt)));
      setCustody(saved.custody ?? 'heldByFinder');
      setLocation(saved.location?.kind === 'point' ? saved.location : null);
      if (resumeQuestions) setStep('questions');
    });
    return () => {
      const request = active.current;
      active.current = null;
      request?.abort();
    };
    // The session owner remounts this flow on reauthentication.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function back() {
    if (busy) return;
    if (issue?.denied) { onBack(); return; }
    setIssue(undefined);
    if (step === 'location' || step === 'questions') setStep('details');
    else if (step === 'preview' && !issue?.unknown) {
      setTextEdit(undefined);
      setPhotoEdit(undefined);
      setStep('questions');
    }
    else onBack();
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  async function save(api: SessionApi, signal: AbortSignal) {
    const at = new Date(occurredAt.replace(' ', 'T'));
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(occurredAt) || !Number.isFinite(+at) || dateField(at) !== occurredAt) {
      throw new FoundPostError(400, 'occurredAt');
    }
    const base = { title, description, occurredAt: at.toISOString(), custody, privateNote };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) await api.draft(id);
    const saved = id
      ? await api.update(id, { ...base, location })
      : await api.create({ type: 'found', ...base, ...(location && { location }) });
    checkActive(signal);
    verifyBeforeWrite.current = false;
    remember(saved);
    return saved;
  }

  function addPhotos() {
    run(async (api, signal) => {
      const saved = await save(api, signal);
      const limit = 5 - saved.photoUploadIds.length;
      if (limit <= 0) throw new FoundPostError(422, 'photos', 'Bản nháp đã có đủ 5 ảnh.');
      const chosen = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: limit });
      checkActive(signal);
      if (chosen.canceled) return;
      const ids = [...saved.photoUploadIds];
      for (const asset of chosen.assets.slice(0, limit)) {
        const key = uploadKeys.current.get(asset.uri) ?? randomUUID();
        uploadKeys.current.set(asset.uri, key);
        const status = await api.uploadPhoto(saved.draftId, asset.uri, key);
        if (['expired', 'failed', 'rejected'].includes(status.status)) {
          uploadKeys.current.delete(asset.uri);
          throw new FoundPostError(422, 'photos', 'Ảnh chưa dùng được. Hãy chọn lại.');
        }
        if (ids.includes(status.uploadId)) continue;
        ids.push(status.uploadId);
        const next = await api.update(saved.draftId, { photoUploadIds: ids });
        checkActive(signal);
        remember(next);
      }
      setNotice('Đã thêm ảnh vào bản nháp.');
    });
  }

  async function refreshPreview(api: SessionApi, signal: AbortSignal, saved: Draft, textReview?: Review) {
    const images = await Promise.all(saved.photoUploadIds.map(id => api.photo(id)));
    const initial = textReview ?? await api.reviewText(saved);
    const fresh = await api.review(saved.draftId, initial.reviewId);
    checkActive(signal);
    setStatuses(images);
    setReview(fresh);
  }

  function preview(questions: Draft['verificationQuestions']) {
    if (!draft) return;
    remember({ ...draft, verificationQuestions: questions });
    run(async (api, signal) => {
      const saved = await api.draft(draft.draftId);
      checkActive(signal);
      await refreshPreview(api, signal, saved);
      remember(saved);
      setTextEdit(undefined);
      setPhotoEdit(undefined);
      setStep('preview');
    });
  }

  function editQuestions(questionId?: string) {
    setFocusQuestionId(questionId);
    setStep('questions');
    setTextEdit(undefined);
    setPhotoEdit(undefined);
  }

  function omitPhoto(id: string) {
    if (!draft) return;
    run(async (api, signal) => {
      const latest = await api.draft(draft.draftId);
      const saved = await api.update(draft.draftId, { photoUploadIds: latest.photoUploadIds.filter(photo => photo !== id) });
      checkActive(signal);
      remember(saved);
      if (photoEdit?.uploadId === id) setPhotoEdit(undefined);
      if (step === 'preview') await refreshPreview(api, signal, saved);
    });
  }

  function coverPhoto(id: string, regions: Region[]) {
    if (!draft) return;
    run(async (api, signal) => {
      await api.maskPhoto(id, regions);
      const saved = await api.draft(draft.draftId);
      checkActive(signal);
      remember(saved);
      await refreshPreview(api, signal, saved);
      setPhotoEdit(undefined);
    });
  }

  function saveTextMask() {
    if (!draft || !review || !textEdit) return;
    run(async (api, signal) => {
      const updated = await api.editReview(draft.draftId, review.reviewId, textEdit);
      await refreshPreview(api, signal, draft, updated);
      setTextEdit(undefined);
    });
  }

  function publish() {
    if (!draft || !review?.publishable || review.verificationQuestionWarnings === undefined || issue?.unknown) return;
    run(async (api, signal) => {
      const saved = await api.publish(draft.draftId, review.reviewId);
      checkActive(signal);
      setPostId(saved.postId);
      setStep('complete');
    }, true);
  }

  function input(label: string, field: string, value: string, change: (text: string) => void, multiline = false) {
    return <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} editable={!busy} style={[styles.input, multiline && styles.multiline]}
        value={value} multiline={multiline} onChangeText={change} />
      {issue?.field === field && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
    </View>;
  }

  const actions = !issue?.denied && !issue?.unknown;
  return <SafeAreaView style={styles.screen}>
    <View style={styles.header}>
      <Button title="Quay lại" disabled={busy} onPress={back} />
      <Text accessibilityRole="header" style={styles.heading}>{step === 'complete' ? 'Đã đăng bài' : 'Đăng bài nhặt'}</Text>
    </View>
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {busy && <ActivityIndicator accessibilityLabel="Đang xử lý" color="#1E4BDD" />}
      {notice && <Text accessibilityRole="alert" style={styles.info}>{notice}</Text>}
      {issue && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
      {issue?.loginRequired && <Button title="Đăng nhập lại" onPress={() => onLogin(knownDraft.current, true)} />}
      {issue?.unknown && <Button title="Kiểm tra Bài viết của tôi" onPress={() => onMyPosts()} />}
      {actions && step === 'details' && <>
        <Text style={styles.step}>1. Thông tin</Text>
        {input('Tiêu đề', 'title', title, setTitle)}
        {input('Mô tả công khai', 'description', description, setDescription, true)}
        {input('Thời gian nhặt · YYYY-MM-DD HH:mm', 'occurredAt', occurredAt, setOccurredAt)}
        <Text style={styles.label}>Hình thức bảo quản</Text>
        {(['heldByFinder', 'handedToAuthorities'] as const).map(value => <Pressable key={value} accessibilityRole="radio"
          accessibilityState={{ checked: custody === value, disabled: busy }} disabled={busy} style={styles.input}
          onPress={() => setCustody(value)}>
          <Text>{custody === value ? '◉ ' : '○ '}{value === 'heldByFinder' ? 'Đang giữ' : 'Đã gửi cơ quan chức năng'}</Text>
        </Pressable>)}
        <Button title={location ? 'Đổi điểm nhặt · VNU Xuân Thủy' : 'Chọn điểm nhặt'} disabled={busy}
          onPress={() => setStep('location')} />
        {input('Ghi chú riêng · chỉ mình tôi', 'privateNote', privateNote, setPrivateNote, true)}
        <Text style={styles.label}>Ảnh đồ nhặt · {draft?.photoUploadIds.length ?? 0}/5</Text>
        {draft?.photoUploadIds.map((id, index) => <View key={id} style={styles.row}>
          <Text>Ảnh {index + 1}</Text><Button title="Bỏ ảnh" disabled={busy} onPress={() => omitPhoto(id)} />
        </View>)}
        <Button title="Thêm ảnh" disabled={busy || draft?.photoUploadIds.length === 5} onPress={addPhotos} />
        <Button title="Lưu nháp" disabled={busy} onPress={() => run(async (api, signal) => {
          await save(api, signal);
          setNotice('Đã lưu nháp.');
        })} />
        <Button title="Tiếp tục" disabled={busy} onPress={() => run(async (api, signal) => {
          await save(api, signal);
          setFocusQuestionId(undefined);
          setStep('questions');
        })} />
      </>}
      {actions && step === 'location' && <PostLocationPicker campus={sampleCampusGeo} type="found" initialLocation={location}
        onConfirm={value => { if (value.kind === 'point') setLocation(value); setStep('details'); setIssue(undefined); }} />}
      {actions && step === 'questions' && draft && <>
        <Text style={styles.step}>2. Xác minh</Text>
        <VerificationQuestionEditor key={draft.draftId} token={token} target={{ kind: 'draft', id: draft.draftId }}
          initial={draft.verificationQuestions} focusId={focusQuestionId} onSaved={preview} disabled={busy}
          onLogin={() => onLogin(draft.draftId, true)} onBack={back} onDenied={denyDraft} />
      </>}
      {actions && step === 'preview' && review && draft && <>
        <Text style={styles.step}>3. Xem trước</Text>
        <View style={styles.card}>
          <Text style={styles.heading}>{review.titlePreview}</Text>
          <Text>{review.descriptionPreview}</Text>
          <Text>{draft.areaId ? 'VNU Xuân Thủy' : 'Chưa chọn điểm nhặt'}</Text>
          <Text>{dateField(new Date(draft.occurredAt))} · {draft.custody === 'heldByFinder' ? 'Đang giữ' : 'Đã gửi cơ quan chức năng'}</Text>
          {statuses.filter(photo => photo.status === 'ready' && photo.previewUrl?.startsWith('https://')).map(photo =>
            <Image key={photo.uploadId} source={{ uri: photo.previewUrl! }} style={styles.photo} accessibilityLabel="Ảnh đã che" />)}
        </View>
        {!review.publishable && <Text style={styles.error}>Văn bản cần được che trước khi đăng.</Text>}
        {review.verificationQuestionWarnings?.map(warning => <View key={warning.questionId} style={styles.field}>
          <Text accessibilityRole="alert" style={styles.info}>
            Câu hỏi “{draft.verificationQuestions.find(question => question.questionId === warning.questionId)?.text}”
            có thể quá dễ vì liên quan đến {warning.publicFields.map(field => clueLabels[field]).join(', ')} công khai.
          </Text>
          <Button title="Sửa câu hỏi này" disabled={busy} onPress={() => editQuestions(warning.questionId)} />
        </View>)}
        {statuses.map((photo, index) => photo.status !== 'ready' && <View key={photo.uploadId} style={styles.field}>
          <Text>Ảnh {index + 1} · {photo.status === 'awaitingRedaction' ? 'Cần che thủ công' : photo.status === 'processing'
            ? 'Đang xử lý' : 'Chưa thể dùng'}</Text>
          {photo.status === 'awaitingRedaction' && <Button title="Che ảnh" disabled={busy} onPress={() => setPhotoEdit(photo)} />}
          <Button title="Bỏ ảnh" disabled={busy} onPress={() => omitPhoto(photo.uploadId)} />
        </View>)}
        {photoEdit && <PhotoMaskEditor key={photoEdit.uploadId} photo={photoEdit} busy={busy}
          onCancel={() => setPhotoEdit(undefined)} onSave={regions => coverPhoto(photoEdit.uploadId, regions)} />}
        <Button title="Cập nhật bản xem trước" disabled={busy} onPress={() => run(async (api, signal) => {
          const saved = await api.draft(draft.draftId);
          await refreshPreview(api, signal, saved);
          remember(saved);
        })} />
        <Button title="Sửa danh sách câu hỏi" disabled={busy} onPress={() => editQuestions()} />
        <Button title="Sửa phần văn bản đã che" disabled={busy} onPress={() => setTextEdit({
          titlePreview: review.titlePreview, descriptionPreview: review.descriptionPreview,
        })} />
        {textEdit && <>
          <Button title="Xem nội dung gốc để sửa" disabled={busy} onPress={() => run(async (api, signal) => {
            const original = await api.originalText(draft.draftId, review.reviewId);
            checkActive(signal);
            setTextEdit({ titlePreview: original.title, descriptionPreview: original.description });
          })} />
          {input('Tiêu đề đã che', 'titlePreview', textEdit.titlePreview, value => setTextEdit({ ...textEdit, titlePreview: value }))}
          {input('Mô tả đã che', 'descriptionPreview', textEdit.descriptionPreview,
            value => setTextEdit({ ...textEdit, descriptionPreview: value }), true)}
          <Button title="Lưu bản che" disabled={busy} onPress={saveTextMask} />
        </>}
        {!draft.areaId && <Text style={styles.error}>{fieldMessages.location}</Text>}
        <Button title="Đăng bài" disabled={busy || !!textEdit || !!photoEdit || !review.publishable ||
          review.verificationQuestionWarnings === undefined} onPress={publish} />
      </>}
      {step === 'complete' && <>
        <Text>Bài báo nhặt đã được đăng công khai.</Text>
        <Button title="Xem bài của tôi" onPress={() => onMyPosts(postId)} />
        <Button title="Về bảng tin" onPress={onBack} />
      </>}
    </ScrollView>
  </SafeAreaView>;
}

function PhotoMaskEditor({ photo, busy, onSave, onCancel }: {
  photo: UploadStatus; busy: boolean; onSave: (regions: Region[]) => void; onCancel: () => void;
}) {
  const [regions, setRegions] = useState<Region[]>([]);
  const start = useRef<{ x: number; y: number } | null>(null);
  const layout = useRef({ width: 1, height: 1 });
  const point = (x: number, y: number) => ({
    x: Math.max(0, Math.min(1, x / layout.current.width)),
    y: Math.max(0, Math.min(1, y / layout.current.height)),
  });
  return <View style={styles.card}>
    <Text style={styles.label}>Chọn vùng che ảnh</Text>
    {photo.previewUrl?.startsWith('https://') && <View
      accessibilityLabel="Kéo để chọn vùng cần che"
      style={styles.maskCanvas} onLayout={event => { layout.current = event.nativeEvent.layout; }}
      onStartShouldSetResponder={() => !busy && regions.length < 24}
      onResponderGrant={event => { start.current = point(event.nativeEvent.locationX, event.nativeEvent.locationY); }}
      onResponderRelease={event => {
        const from = start.current;
        start.current = null;
        if (!from) return;
        const to = point(event.nativeEvent.locationX, event.nativeEvent.locationY);
        const width = Math.abs(from.x - to.x), height = Math.abs(from.y - to.y);
        if (width > 0 && height > 0) setRegions(previous => [...previous,
          { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width, height }]);
      }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image source={{ uri: photo.previewUrl }} resizeMode="stretch" style={StyleSheet.absoluteFill} />
        {regions.map((region, index) => <View key={index} style={{
          position: 'absolute', backgroundColor: '#121826',
          left: `${region.x * 100}%`, top: `${region.y * 100}%`,
          width: `${region.width * 100}%`, height: `${region.height * 100}%`,
        }} />)}
      </View>
    </View>}
    <Text>Nếu dịch vụ kiểm ảnh chưa khả dụng, hãy che toàn bộ hoặc bỏ ảnh.</Text>
    <Button title="Che toàn bộ ảnh" disabled={busy} onPress={() => setRegions([{ x: 0, y: 0, width: 1, height: 1 }])} />
    {!!regions.length && <Button title="Gỡ vùng che cuối" disabled={busy} onPress={() => setRegions(items => items.slice(0, -1))} />}
    <View style={styles.row}>
      <Button title="Hủy" disabled={busy} onPress={onCancel} />
      <Button title="Lưu vùng che" disabled={busy || !regions.length} onPress={() => onSave(regions)} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, backgroundColor: '#fff' },
  heading: { color: '#14234A', fontWeight: '700', fontSize: 20 },
  body: { padding: 20, paddingBottom: 40, gap: 14 },
  step: { color: '#1E4BDD', fontSize: 16, fontWeight: '700' },
  field: { gap: 6 },
  label: { fontWeight: '700', color: '#14234A' },
  input: { paddingHorizontal: 12, paddingVertical: 10, borderColor: '#C7D2E5', borderWidth: 1, borderRadius: 8, backgroundColor: '#fff' },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  error: { color: '#991B1B' },
  info: { backgroundColor: '#EDF2FF', color: '#14234A', padding: 12, borderRadius: 8 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, gap: 8 },
  photo: { width: '100%', height: 160, borderRadius: 8 },
  maskCanvas: { height: 220, backgroundColor: '#E5E7EB', overflow: 'hidden' },
});
