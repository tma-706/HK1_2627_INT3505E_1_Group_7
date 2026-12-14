import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { imageFailure, selectPhoto, type PendingPhoto } from '../media/image-upload';
import { sampleCampusGeo } from '@lost-found/post-rules/geo';
import { FeedPostDetails } from '../discovery/PostDetail';
import { DateTimeFields, dateTimeValue, selectedDateTime, type DateTimeValue } from './LostTimeRange';
import { PostLocationPicker } from '../geo/PostLocationFields';
import VerificationQuestionEditor from './VerificationQuestionEditor';
import DocumentFields, { postTitle } from './DocumentFields';
import DocumentPhotoReview from './DocumentPhotoReview';
import { isDocumentCategory, type DocumentDetails } from '@lost-found/post-rules/categories';
import { foundPostApi, FoundPostError, type Draft, type FoundInput, type Review, type UploadStatus } from './found-post-api';

type Step = 'details' | 'questions' | 'preview' | 'complete';
type SessionApi = ReturnType<typeof foundPostApi>;
type Issue = { message: string; field?: string; unknown?: boolean; denied?: boolean; loginRequired?: boolean };
const fieldMessages: Record<string, string> = {
  categoryId: 'Chọn loại đồ.',
  title: 'Nhập tiêu đề, tối đa 100 ký tự.',
  description: 'Nhập mô tả, tối đa 2.000 ký tự.',
  publicLocationLabel: 'Địa điểm hiển thị tối đa 100 ký tự.',
  privateNote: 'Mô tả riêng tư tối đa 1.000 ký tự.',
  occurredAt: 'Chọn ngày và giờ nhặt đồ.',
  location: 'Chọn điểm nhặt trong khuôn viên trước khi đăng.',
  verificationQuestions: 'Thêm 1–3 câu hỏi xác minh hợp lệ.',
  questions: 'Nhập từ 1 đến 3 câu, mỗi câu tối đa 200 ký tự.',
  textReviewId: 'Hoàn tất che văn bản trước khi đăng.',
  photoUploadIds: 'Ảnh chưa sẵn sàng. Hãy kiểm tra hoặc bỏ ảnh đó.',
};
const clueLabels = { title: 'tiêu đề', description: 'mô tả', occurredAt: 'thời gian', areaId: 'khu vực', publicLocationLabel: 'địa điểm hiển thị',
  photos: 'ảnh', custody: 'cách bảo quản' };

function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Request cancelled');
}

// Required by the existing public-post API. Never populate this with the author's private note.
const defaultPublicDescription = 'Bài báo nhặt đồ trong khuôn viên.';

export default function FoundPostFlow({ token, resumeId, resumeQuestions, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; resumeQuestions?: boolean; onBack: () => void;
  onLogin: (draftId?: string, editQuestions?: boolean) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>();
  const [customTitle, setCustomTitle] = useState('');
  const [privateNote, setPrivateNote] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [documentDetails, setDocumentDetails] = useState<DocumentDetails>({});
  const [publicLocationLabel, setPublicLocationLabel] = useState('');
  const [occurredAt, setOccurredAt] = useState<DateTimeValue>({});
  const [mapInteracting, setMapInteracting] = useState(false);
  const [location, setLocation] = useState<NonNullable<FoundInput['location']> | null>(null);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const [statuses, setStatuses] = useState<UploadStatus[]>([]);
  const [review, setReview] = useState<Review>();
  const [textEdit, setTextEdit] = useState<{ titlePreview: string; descriptionPreview: string; publicLocationLabelPreview?: string | null }>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const [postId, setPostId] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const knownDraft = useRef(resumeId);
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
    setStatuses([]);
    setPendingPhotos([]);
    setCustomTitle('');
    setPrivateNote('');
    setPublicLocationLabel('');
    setLocation(null);
    setIssue({ denied: true, loginRequired: status === 401, message: status === 401 ? 'Phiên đã hết hạn.'
      : status === 403 ? 'Bạn không có quyền thao tác.' : 'Bản nháp không khả dụng.' });
  }

  function run(action: (api: SessionApi, signal: AbortSignal) => Promise<void>, publishing = false, uploads = 0) {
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
    }, 45_000 + uploads * 30_000);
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
      setIssue({ field, message: (field && fieldMessages[field]) || (error instanceof FoundPostError && (field === 'photos' || status < 500)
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
      setCustomTitle(saved.title);
      setCategoryId(saved.categoryId);
      setDocumentDetails(saved.documentDetails ?? {});
      setPrivateNote(saved.privateNote ?? '');
      setPublicLocationLabel(saved.publicLocationLabel ?? '');
      setOccurredAt(dateTimeValue(new Date(saved.occurredAt)));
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
    if (busy || pickingPhotos) return;
    if (issue?.denied) { onBack(); return; }
    setIssue(undefined);
    if (step === 'questions') setStep('details');
    else if (step === 'preview' && !issue?.unknown) {
      setTextEdit(undefined);
      setStep('questions');
    }
    else onBack();
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  async function save(api: SessionApi, signal: AbortSignal) {
    if (!categoryId) throw new FoundPostError(400, 'categoryId');
    const title = postTitle(categoryId, customTitle, draft);
    if (!title.trim() || [...title].length > 100) throw new FoundPostError(400, 'title');
    const selected = selectedDateTime(occurredAt);
    if (!selected) throw new FoundPostError(400, 'occurredAt');
    const base = { title, categoryId, documentDetails: isDocumentCategory(categoryId) ? documentDetails : {}, occurredAt: selected.toISOString(), privateNote, publicLocationLabel: publicLocationLabel.trim() };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) await api.draft(id);
    let saved = id
      ? await api.update(id, { ...base, location })
      : await api.create({ type: 'found', ...base, description: defaultPublicDescription,
        custody: 'heldByFinder', ...(location && { location }) });
    checkActive(signal);
    verifyBeforeWrite.current = false;
    remember(saved);
    for (const pending of pendingPhotos) {
      const knownUpload = pending.remote?.grant.uploadId;
      if (!knownUpload || !saved.photoUploadIds.includes(knownUpload)) {
        const photo = await api.uploadPhoto(saved.draftId, pending);
        checkActive(signal);
        saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
        checkActive(signal);
        remember(saved);
      }
      setPendingPhotos(items => items.filter(item => item !== pending));
    }
    return saved;
  }

  const photoCount = (draft?.photoUploadIds.length ?? 0) + pendingPhotos.length;

  async function addPhotos() {
    const remaining = 5 - photoCount;
    if (active.current || pickingPhotos || remaining <= 0) return;
    setPickingPhotos(true);
    if (issue?.field === 'photos') setIssue(undefined);
    try {
      const chosen = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: remaining > 1,
        orderedSelection: remaining > 1, selectionLimit: remaining });
      if (chosen.canceled) return;
      const selected = chosen.assets.map(({ uri }) => selectPhoto(uri));
      setPendingPhotos(items => {
        const used = new Set(items.map(item => item.uri));
        return [...items, ...selected.filter(({ uri }) => {
          if (used.has(uri)) return false;
          used.add(uri);
          return true;
        }).slice(0, remaining)];
      });
    } catch {
      setIssue({ field: 'photos', message: 'Chưa mở được thư viện ảnh. Hãy thử lại.' });
    } finally {
      setPickingPhotos(false);
    }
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
      setStep('preview');
    });
  }

  function omitPhoto(id: string) {
    if (!draft) return;
    run(async (api, signal) => {
      const latest = await api.draft(draft.draftId);
      const saved = await api.update(draft.draftId, { photoUploadIds: latest.photoUploadIds.filter(photo => photo !== id) });
      checkActive(signal);
      remember(saved);
      if (step === 'preview') await refreshPreview(api, signal, saved);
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

  const draftId = draft?.draftId;
  const uploadIds = draft?.photoUploadIds;
  const reviewId = review?.reviewId;
  const waitingForPhotos = statuses.some(photo => photo.status === 'processing' || photo.status === 'pendingUpload');
  useEffect(() => {
    if (step !== 'preview' || busy || !draftId || !reviewId || !uploadIds?.length) return;
    const request = new AbortController();
    const api = foundPostApi(token, request.signal);
    const interval = waitingForPhotos ? 2000 : 30_000;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const photos = await Promise.all(uploadIds!.map(id => api.photo(id)));
        const fresh = waitingForPhotos ? await api.review(draftId!, reviewId!) : undefined;
        if (request.signal.aborted) return;
        setStatuses(photos);
        if (fresh) setReview(fresh);
      } catch {
        // Retain the current preview while a transient status request fails.
      }
      if (!request.signal.aborted) timer = setTimeout(refresh, interval);
    }
    timer = setTimeout(refresh, interval);
    return () => { request.abort(); clearTimeout(timer); };
  }, [step, busy, token, draftId, reviewId, uploadIds, waitingForPhotos]);

  const readyToPublish = Boolean(draft?.areaId && draft.photoUploadIds.length &&
    draft.photoUploadIds.every(id => statuses.some(photo => photo.uploadId === id && photo.status === 'ready' &&
      (!isDocumentCategory(draft.categoryId) || photo.documentProcessing?.status === 'approved'))) &&
    review?.publishable && review.verificationQuestionWarnings !== undefined && !textEdit);
  const previewPhotos = (uploadIds ?? []).flatMap((imageId, index) => {
    const photo = statuses.find(value => value.uploadId === imageId);
    const url = isDocumentCategory(draft?.categoryId ?? '') ? photo?.documentProcessing?.previewUrl : photo?.previewUrl;
    return photo?.status === 'ready' && url
      ? [{ imageId, url, altText: `Ảnh ${index + 1}` }] : [];
  });

  function publish() {
    if (!draft || !review || !readyToPublish || issue?.unknown) return;
    run(async (api, signal) => {
      const saved = await api.publish(draft.draftId, review.reviewId);
      checkActive(signal);
      setPostId(saved.postId);
      setStep('complete');
    }, true);
  }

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
  const hasLegacyPublicDescription = Boolean(draft && draft.description !== defaultPublicDescription);
  return <Screen>
    <Header title={step === 'complete' ? 'Đã đăng bài' : step === 'preview' ? 'Xem trước' : 'Đăng bài nhặt'}
      onBack={back} disabled={busy || pickingPhotos} />
    <ScrollView scrollEnabled={!mapInteracting} contentContainerStyle={step === 'preview' ? styles.previewBody : styles.body} keyboardShouldPersistTaps="handled">
      {busy && <ActivityIndicator accessibilityLabel="Đang xử lý" color={colors.accent} />}
      {notice && <Text accessibilityRole="alert" style={styles.info}>{notice}</Text>}
      {issue && !(step === 'details' && ['photos', 'title', 'categoryId'].includes(issue.field ?? '')) &&
        <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
      {issue?.loginRequired && <Button title="Đăng nhập lại" onPress={() => onLogin(knownDraft.current, true)} />}
      {issue?.unknown && <Button title="Kiểm tra Bài viết của tôi" onPress={() => onMyPosts()} />}
      {actions && step === 'details' && <>
        <Text style={styles.step}>1. Thông tin</Text>
        <DocumentFields category={categoryId} title={customTitle} details={documentDetails} onDetails={setDocumentDetails}
          error={issue?.field === 'title' || issue?.field === 'categoryId' ? issue.message : undefined}
          onCategory={value => { setCategoryId(value); setIssue(undefined); }} onTitle={setCustomTitle} disabled={busy} postType="found" />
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
            onPress={() => setPendingPhotos(items => items.filter(item => item.key !== key))} />
        </View>)}
        {issue?.field === 'photos' && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
        {photoCount === 0 && <Text style={styles.hint}>Cần ít nhất một ảnh để đăng bài.</Text>}
        <Button title="Thêm ảnh" disabled={busy || pickingPhotos || photoCount >= 5} onPress={() => void addPhotos()} />
        {isDocumentCategory(categoryId) && <Button title="Lưu ảnh để che và xem trước" disabled={busy || pickingPhotos}
          onPress={() => run(async (api, signal) => { await save(api, signal); }, false, pendingPhotos.length)} />}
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
          <Button title="Xem nội dung gốc để sửa" disabled={busy} onPress={() => run(async (api, signal) => {
            const original = await api.originalText(draft.draftId, review.reviewId);
            checkActive(signal);
            setTextEdit({ titlePreview: original.title, descriptionPreview: original.description, publicLocationLabelPreview: original.publicLocationLabel ?? null });
          })} />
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
      <Button tone="plain" title="Lưu nháp" disabled={busy || pickingPhotos} onPress={() => run(async (api, signal) => {
        await save(api, signal);
        setNotice('Đã lưu nháp.');
      }, false, pendingPhotos.length)} />
      <View style={styles.next}>
        <Button tone="primary" title="Tiếp tục" disabled={busy || pickingPhotos} onPress={() => run(async (api, signal) => {
          await save(api, signal);
          setStep('questions');
        }, false, pendingPhotos.length)} />
      </View>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  heading: { color: colors.ink, fontWeight: '700', fontSize: 20 },
  previewBody: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 24, gap: 14 },
  previewFooter: { paddingHorizontal: 18, paddingVertical: 12, backgroundColor: colors.surface,
    borderTopWidth: 1, borderColor: colors.border },
  body: { padding: 20, paddingBottom: 24, gap: 14 },
  footer: { paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  next: { flex: 1 },
  step: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  field: { gap: 6 },
  label: { fontWeight: '700', color: colors.ink },
  input: { paddingHorizontal: 12, paddingVertical: 10, borderColor: colors.border, borderWidth: 1, borderRadius: 15, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: 13 },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  error: { color: colors.error },
  info: { backgroundColor: colors.soft, color: colors.ink, padding: 12, borderRadius: 8 },
  card: { backgroundColor: colors.surface, borderRadius: 19, padding: 16, gap: 8 },
  photo: { width: '100%', height: 160, borderRadius: 8 },
});
