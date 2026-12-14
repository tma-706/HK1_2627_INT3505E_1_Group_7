import { displayablePhoto } from '../media/photo-uri';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { selectPhoto, type PendingPhoto } from '../media/image-upload';
import { sampleCampusGeo, searchRadius } from '@lost-found/post-rules/geo';
import LostTimeRange, { dateTimeValue, lostTimeLabel, selectedDateTime, type TimeRange } from './LostTimeRange';
import { PostLocationPicker } from '../geo/PostLocationFields';
import { FoundPostError, postDraftApi, type Draft, type LostInput, type UploadStatus } from './found-post-api';
import DocumentFields, { postTitle } from './DocumentFields';
import DocumentPhotoReview from './DocumentPhotoReview';
import SignedPreviewImage from '../../shared/ui/SignedPreviewImage';
import { isDocumentCategory, type DocumentDetails } from '@lost-found/post-rules/categories';

type Step = 'details' | 'preview' | 'complete';
type Api = ReturnType<typeof postDraftApi>;
type Issue = { message: string; field?: string; unavailable?: boolean; unknown?: boolean };
const fields: Record<string, string> = {
  categoryId: 'Chọn loại đồ.',
  title: 'Nhập tiêu đề, tối đa 100 ký tự.',
  description: 'Nhập mô tả, tối đa 2.000 ký tự.',
  occurredAt: 'Chọn ngày và giờ bắt đầu của khoảng thời gian mất.',
  occurredUntil: 'Chọn ngày và giờ kết thúc từ mốc bắt đầu trở đi.',
  location: 'Xác nhận khu vực mất trước khi lưu bài.',
  photoUploadIds: 'Kiểm tra ảnh hoặc gỡ ảnh chưa sẵn sàng.',
  contentType: 'Chọn ảnh JPG, PNG hoặc WebP.',
  sizeBytes: 'Ảnh tối đa 10 MB.',
};
const photoMessages: Record<UploadStatus['status'], string> = {
  pendingUpload: 'Đang tải lên', processing: 'Đang xử lý',
  ready: 'Sẵn sàng', rejected: 'Tệp ảnh không hợp lệ', expired: 'Lượt tải lên đã hết hạn', failed: 'Xử lý ảnh thất bại',
};

function activeRequest(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Request cancelled');
}

export default function LostPostFlow({ token, resumeId, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; onBack: () => void; onLogin: (draftId?: string) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>();
  const [customTitle, setCustomTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [documentDetails, setDocumentDetails] = useState<DocumentDetails>({});
  const [range, setRange] = useState<TimeRange>({ from: {}, to: {} });
  const [mapInteracting, setMapInteracting] = useState(false);
  const [location, setLocation] = useState<NonNullable<LostInput['location']> | null>(null);
  const [photos, setPhotos] = useState<UploadStatus[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [postId, setPostId] = useState<string>();
  const knownDraft = useRef(resumeId);
  const active = useRef<AbortController | null>(null);
  const verifyBeforeWrite = useRef(false);

  function remember(saved: Draft) {
    if (saved.type !== 'lost' || (knownDraft.current && saved.draftId !== knownDraft.current)) {
      throw new FoundPostError(404);
    }
    knownDraft.current = saved.draftId;
    onDraftKnown(saved.draftId);
    setDraft(saved);
  }

  function run(label: string, operation: (api: Api, signal: AbortSignal) => Promise<void>, publishing = false, uploads = 0) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(label);
    setIssue(undefined);
    setNotice('');
    const timer = setTimeout(() => request.abort(), 45_000 + uploads * 30_000);
    void operation(postDraftApi(token, request.signal), request.signal).catch((error: unknown) => {
      if (active.current !== request) return;
      const status = error instanceof FoundPostError ? error.status : 0;
      if (status === 401) return onLogin(knownDraft.current);
      if (status === 403 || status === 404) {
        setDraft(undefined);
        setPhotos([]);
        setIssue({ unavailable: true, message: status === 403
          ? 'Tài khoản hiện tại chưa có quyền tiếp tục.' : 'Bản nháp không khả dụng.' });
        return;
      }
      if (publishing && (status === 0 || status === 409 || status >= 500)) {
        setIssue({ unknown: true, message: 'Chưa xác nhận được kết quả. Bạn có thể kiểm tra trong Bài viết của tôi.' });
        return;
      }
      if (status === 0 || status === 409 || status >= 500) verifyBeforeWrite.current = true;
      const field = error instanceof FoundPostError ? error.field : undefined;
      const message = error instanceof FoundPostError && field === 'photos' ? error.message : field && fields[field];
      setIssue({ field, message: message || 'Chưa thể hoàn tất thao tác. Hãy kiểm tra thông tin hoặc thử lại.' });
    }).finally(() => {
      clearTimeout(timer);
      if (active.current === request) {
        active.current = null;
        setBusy('');
      }
    });
  }

  function loadDraft() {
    if (!resumeId) return;
    run('Đang tải bản nháp…', async (api, signal) => {
      const saved = await api.draft(resumeId);
      activeRequest(signal);
      remember(saved);
      setCustomTitle(saved.title);
      setCategoryId(saved.categoryId);
      setDocumentDetails(saved.documentDetails ?? {});
      setDescription(saved.description);
      setRange({ from: dateTimeValue(new Date(saved.occurredAt)), to: dateTimeValue(new Date(saved.occurredUntil ?? saved.occurredAt)) });
      const location = saved.location?.kind === 'circle' ? saved.location : null;
      setLocation(location && {
        ...location,
        radiusM: Math.min(searchRadius.max, Math.max(searchRadius.min, location.radiusM)),
      });
    });
  }

  useEffect(() => {
    loadDraft();
    return () => {
      const request = active.current;
      active.current = null;
      request?.abort();
    };
    // AppRouter remounts this component when the session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadIds = draft?.photoUploadIds;
  useEffect(() => {
    if (step === 'complete' || !uploadIds?.length) return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const values = await Promise.all(uploadIds!.map(id => postDraftApi(token, request.signal).photo(id)));
        if (request.signal.aborted) return;
        setPhotos(values);
        timer = setTimeout(refresh, values.some(value => value.status === 'processing') ? 2000 : 30_000);
      } catch {
        if (!request.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { request.abort(); clearTimeout(timer); };
  }, [step, token, uploadIds]);

  function back() {
    if (busy || pickingPhotos) return;
    if (issue?.unavailable || issue?.unknown || step === 'complete' || step === 'details') onBack();
    else { setIssue(undefined); setStep('details'); }
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  async function save(api: Api, signal: AbortSignal) {
    if (!categoryId) throw new FoundPostError(400, 'categoryId');
    const title = postTitle(categoryId, customTitle, draft);
    if ([...title].length > 100 || !title.trim()) throw new FoundPostError(400, 'title');
    if ([...description].length > 2000 || !description.trim()) {
      throw new FoundPostError(400, 'description');
    }
    const from = selectedDateTime(range.from);
    const to = selectedDateTime(range.to);
    if (!from) throw new FoundPostError(400, 'occurredAt');
    if (!to) throw new FoundPostError(400, 'occurredUntil', 'Chọn ngày và giờ kết thúc.');
    if (to < from) throw new FoundPostError(400, 'occurredUntil');
    const values = { title, description, categoryId, documentDetails: isDocumentCategory(categoryId) ? documentDetails : {}, occurredAt: from.toISOString(), occurredUntil: to.toISOString() };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) {
      const current = await api.draft(id);
      activeRequest(signal);
      remember(current);
    }
    let saved = id
      ? await api.update(id, { ...values, location })
      : await api.create({ type: 'lost', ...values, ...(location && { location }) });
    activeRequest(signal);
    remember(saved);
    verifyBeforeWrite.current = false;
    for (const pending of pendingPhotos) {
      const knownUpload = pending.remote?.grant.uploadId;
      if (!knownUpload || !saved.photoUploadIds.includes(knownUpload)) {
        const photo = await api.uploadPhoto(saved.draftId, pending);
        activeRequest(signal);
        saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
        activeRequest(signal);
        remember(saved);
      }
      setPendingPhotos(items => items.filter(item => item !== pending));
    }
    return saved;
  }

  const photoCount = (uploadIds?.length ?? 0) + pendingPhotos.length;

  async function addPhotos() {
    const remaining = 5 - photoCount;
    if (active.current || pickingPhotos || remaining <= 0) return;
    setPickingPhotos(true);
    if (issue?.field === 'photos') setIssue(undefined);
    try {
      const selection = await launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: remaining > 1, orderedSelection: remaining > 1, selectionLimit: remaining,
      });
      if (selection.canceled) return;
      setPendingPhotos(items => {
        const used = new Set(items.map(item => item.uri));
        const selected = selection.assets.flatMap(({ uri }) => {
          if (used.has(uri)) return [];
          used.add(uri);
          return [selectPhoto(uri)];
        });
        return [...items, ...selected.slice(0, remaining)];
      });
    } catch {
      setIssue({ field: 'photos', message: 'Chưa mở được thư viện ảnh. Hãy thử lại.' });
    } finally {
      setPickingPhotos(false);
    }
  }

  function removePhoto(id: string) {
    if (!draft) return;
    run('Đang gỡ ảnh…', async (api, signal) => {
      const current = verifyBeforeWrite.current ? await api.draft(draft.draftId) : draft;
      activeRequest(signal);
      remember(current);
      const saved = current.photoUploadIds.includes(id) ? await api.update(current.draftId, {
        photoUploadIds: current.photoUploadIds.filter(value => value !== id),
      }) : current;
      activeRequest(signal);
      verifyBeforeWrite.current = false;
      setPhotos(values => values.filter(photo => photo.uploadId !== id));
      remember(saved);
    });
  }

  function preview() {
    run('Đang chuẩn bị xem trước…', async (api, signal) => {
      const saved = await save(api, signal);
      const current = await api.draft(saved.draftId);
      const images = await Promise.all(current.photoUploadIds.map(id => api.photo(id)));
      activeRequest(signal);
      remember(current);
      setPhotos(images);
      setStep('preview');
    }, false, pendingPhotos.length);
  }

  const ready = draft?.location?.kind === 'circle'
    && draft.photoUploadIds.every(id => photos.some(photo => photo.uploadId === id && photo.status === 'ready' &&
      (!isDocumentCategory(draft.categoryId) || photo.documentProcessing?.status === 'approved')));

  function publish() {
    if (!draft || !ready) return;
    run('Đang xác nhận…', async (api, signal) => {
      const result = await api.publish(draft.draftId);
      activeRequest(signal);
      if (result.type !== 'lost' || !result.postId) throw new Error('Unexpected saved post');
      setPostId(result.postId);
      setStep('complete');
    }, true);
  }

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
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.callout}>{notice}</Text>}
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
          onCategory={value => { setCategoryId(value); setIssue(undefined); }} onTitle={setCustomTitle} disabled={!!busy} />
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
            onPress={() => setPendingPhotos(items => items.filter(item => item.key !== key))} />
        </View>)}
        {issue?.field === 'photos' && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
        <Button title="Thêm ảnh" onPress={() => void addPhotos()} disabled={!!busy || pickingPhotos || photoCount >= 5} />
        {isDocumentCategory(categoryId) && <Button title="Lưu ảnh để che và xem trước" disabled={!!busy || pickingPhotos}
          onPress={() => run('Đang lưu ảnh…', async (api, signal) => { await save(api, signal); }, false, pendingPhotos.length)} />}
        {draft && isDocumentCategory(draft.categoryId) && draft.photoUploadIds.length > 0 && <DocumentPhotoReview token={token} ids={draft.photoUploadIds} onPhotos={setPhotos} />}
      </>}
    </ScrollView>
    {step === 'details' && !issue?.unavailable && !issue?.unknown && (!resumeId || draft) && <View style={styles.footer}>
      <Button tone="plain" title="Lưu nháp" onPress={() => run('Đang lưu nháp…', async (api, signal) => {
        await save(api, signal);
        setNotice('Đã lưu nháp.');
      }, false, pendingPhotos.length)} disabled={!!busy || pickingPhotos} />
      <View style={styles.next}>
        <Button title="Xem trước" tone="primary" onPress={preview} disabled={!!busy || pickingPhotos} />
      </View>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 24, gap: 12 },
  footer: { paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  next: { flex: 1 },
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
