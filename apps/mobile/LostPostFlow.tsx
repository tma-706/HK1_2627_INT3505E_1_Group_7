import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Button, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { sampleCampusGeo } from '../core/src/modules/posts/campus-geo';
import { PostLocationPicker } from './geo/PostLocationFields';
import { FoundPostError, postDraftApi, type Draft, type LostInput, type UploadStatus } from './found-post-api';

type Step = 'details' | 'location' | 'preview' | 'complete';
type Api = ReturnType<typeof postDraftApi>;
type Issue = { message: string; field?: string; unavailable?: boolean; unknown?: boolean };
const fields: Record<string, string> = {
  title: 'Nhập tiêu đề từ 5 đến 100 ký tự.',
  description: 'Nhập mô tả từ 20 đến 2.000 ký tự.',
  occurredAt: 'Nhập thời điểm theo mẫu YYYY-MM-DD HH:mm.',
  location: 'Xác nhận khu vực mất trước khi lưu bài.',
  photoUploadIds: 'Kiểm tra ảnh hoặc gỡ ảnh chưa sẵn sàng.',
  photos: 'Chọn ảnh JPG, PNG hoặc WebP, tối đa 10 MB mỗi ảnh.',
  contentType: 'Chọn ảnh JPG, PNG hoặc WebP.',
  sizeBytes: 'Ảnh tối đa 10 MB.',
};
const photoMessages: Record<UploadStatus['status'], string> = {
  pendingUpload: 'Chưa tải lên', processing: 'Đang xử lý', awaitingRedaction: 'Ảnh chưa sẵn sàng',
  ready: 'Sẵn sàng', rejected: 'Tệp ảnh không hợp lệ', expired: 'Lượt tải lên đã hết hạn', failed: 'Xử lý ảnh thất bại',
};

function localDate(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

function activeRequest(signal: AbortSignal) {
  if (signal.aborted) throw new Error('Request cancelled');
}

export default function LostPostFlow({ token, resumeId, onBack, onLogin, onMyPosts, onDraftKnown }: {
  token: string; resumeId?: string; onBack: () => void; onLogin: (draftId?: string) => void;
  onMyPosts: (postId?: string) => void; onDraftKnown: (draftId: string) => void;
}) {
  const [step, setStep] = useState<Step>('details');
  const [draft, setDraft] = useState<Draft>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [occurredAt, setOccurredAt] = useState(() => localDate(new Date()));
  const [location, setLocation] = useState<NonNullable<LostInput['location']> | null>(null);
  const [photos, setPhotos] = useState<UploadStatus[]>([]);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [postId, setPostId] = useState<string>();
  const knownDraft = useRef(resumeId);
  const active = useRef<AbortController | null>(null);
  const verifyBeforeWrite = useRef(false);
  const uploadKeys = useRef(new Map<string, string>());

  function remember(saved: Draft) {
    if (saved.type !== 'lost' || (knownDraft.current && saved.draftId !== knownDraft.current)) {
      throw new FoundPostError(404);
    }
    knownDraft.current = saved.draftId;
    onDraftKnown(saved.draftId);
    setDraft(saved);
  }

  function run(label: string, operation: (api: Api, signal: AbortSignal) => Promise<void>, publishing = false) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(label);
    setIssue(undefined);
    setNotice('');
    const timer = setTimeout(() => request.abort(), 45_000);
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
      setIssue({ field, message: (field && fields[field]) || 'Chưa thể hoàn tất thao tác. Hãy kiểm tra thông tin hoặc thử lại.' });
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
      setTitle(saved.title);
      setDescription(saved.description);
      setOccurredAt(localDate(new Date(saved.occurredAt)));
      setLocation(saved.location?.kind === 'circle' ? saved.location : null);
    });
  }

  useEffect(() => {
    loadDraft();
    return () => {
      const request = active.current;
      active.current = null;
      request?.abort();
    };
    // RegistrationFlow remounts this component when the session changes.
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
    if (busy) return;
    if (issue?.unavailable || issue?.unknown || step === 'complete' || step === 'details') onBack();
    else { setIssue(undefined); setStep('details'); }
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  async function save(api: Api, signal: AbortSignal) {
    if ([...title].length < 5 || [...title].length > 100 || !title.trim()) throw new FoundPostError(400, 'title');
    if ([...description].length < 20 || [...description].length > 2000 || !description.trim()) {
      throw new FoundPostError(400, 'description');
    }
    const date = new Date(occurredAt.replace(' ', 'T'));
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(occurredAt) || !Number.isFinite(+date) || localDate(date) !== occurredAt) {
      throw new FoundPostError(400, 'occurredAt');
    }
    const values = { title, description, occurredAt: date.toISOString() };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) {
      const current = await api.draft(id);
      activeRequest(signal);
      remember(current);
    }
    const saved = id
      ? await api.update(id, { ...values, location })
      : await api.create({ type: 'lost', ...values, ...(location && { location }) });
    activeRequest(signal);
    remember(saved);
    verifyBeforeWrite.current = false;
    return saved;
  }

  function addPhotos() {
    run('Đang tải ảnh…', async (api, signal) => {
      const remaining = 5 - (draft?.photoUploadIds.length ?? 0);
      if (remaining < 1) throw new FoundPostError(422, 'photoUploadIds');
      const selection = await launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: remaining,
      });
      activeRequest(signal);
      if (selection.canceled) return;
      let saved = await save(api, signal);
      for (const { uri } of selection.assets.slice(0, 5 - saved.photoUploadIds.length)) {
        const key = uploadKeys.current.get(uri) ?? randomUUID();
        uploadKeys.current.set(uri, key);
        const photo = await api.uploadPhoto(saved.draftId, uri, key);
        activeRequest(signal);
        if (photo.status === 'expired' || photo.status === 'failed' || photo.status === 'rejected') {
          uploadKeys.current.delete(uri);
          throw new FoundPostError(422, 'photos');
        }
        if (!saved.photoUploadIds.includes(photo.uploadId)) {
          saved = await api.update(saved.draftId, { photoUploadIds: [...saved.photoUploadIds, photo.uploadId] });
          activeRequest(signal);
          remember(saved);
        }
      }
    });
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
    });
  }

  const ready = draft?.location?.kind === 'circle'
    && draft.photoUploadIds.every(id => photos.some(photo => photo.uploadId === id && photo.status === 'ready'));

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
      {photo?.previewUrl?.startsWith('https://') && <Image source={{ uri: photo.previewUrl }}
        style={styles.photo} accessibilityLabel={`Ảnh ${index + 1}`} />}
      <Text>{`Ảnh ${index + 1} · ${photo ? photoMessages[photo.status] : 'Đang tải trạng thái'}`}</Text>
      {step === 'details' && <Button title="Gỡ ảnh" disabled={!!busy} onPress={() => removePhoto(id)} />}
    </View>;
  });

  return <SafeAreaView style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.heading}>{step === 'location' ? 'Chọn khu vực mất' : 'Báo mất'}</Text>
      {!!busy && <View style={styles.status}><ActivityIndicator /><Text accessibilityLiveRegion="polite">{busy}</Text></View>}
      {issue && <Text accessibilityRole="alert" style={styles.error}>{issue.message}</Text>}
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.callout}>{notice}</Text>}
      {issue?.unavailable ? <Button title="Quay lại" onPress={onBack} /> : issue?.unknown ? <>
        <Button title="Kiểm tra bài của tôi" onPress={() => onMyPosts()} />
        <Button title="Về bảng tin" onPress={onBack} />
      </> : step === 'complete' ? <>
        <Text style={styles.heading}>Đã lưu bài báo mất</Text>
        <Text style={styles.callout}>Chỉ bạn có thể xem bài này. Bài đã vào hàng đợi đối sánh.</Text>
        <Button title="Xem bài của tôi" onPress={() => onMyPosts(postId)} />
        <Button title="Về bảng tin" onPress={onBack} />
      </> : step === 'location' ? <>
        <PostLocationPicker campus={sampleCampusGeo} type="lost" initialLocation={location}
          onConfirm={selected => { if (selected.kind === 'circle') setLocation(selected); setStep('details'); }} />
        <Button title="Quay lại biểu mẫu" onPress={back} />
      </> : step === 'preview' && draft ? <>
        <Text style={styles.heading}>Xem trước</Text>
        <Text style={styles.callout}>Chỉ bạn có thể xem bài báo mất.</Text>
        <View style={styles.card}>
          <Text style={styles.label}>{draft.title}</Text>
          <Text>{draft.description}</Text>
          <Text>{localDate(new Date(draft.occurredAt))}</Text>
          <Text>{draft.location?.kind === 'circle'
            ? `VNU Xuân Thủy · Bán kính ${draft.location.radiusM} m` : fields.location}</Text>
        </View>
        {photoRows}
        {!ready && <Text accessibilityRole="alert" style={styles.error}>{draft.location ? fields.photoUploadIds : fields.location}</Text>}
        <Button title="Sửa thông tin" onPress={back} disabled={!!busy} />
        <Button title="Xác nhận báo mất" color="#1E4BDD" onPress={publish} disabled={!!busy || !ready} />
      </> : resumeId && !draft ? <>
        <Button title="Thử tải lại bản nháp" onPress={loadDraft} disabled={!!busy} />
        <Button title="Về bảng tin" onPress={back} disabled={!!busy} />
      </> : <>
        <Text style={styles.label}>Tiêu đề</Text>
        <TextInput accessibilityLabel="Tiêu đề" value={title} onChangeText={setTitle} editable={!busy} style={styles.input} />
        {issue?.field === 'title' && <Text style={styles.error}>{issue.message}</Text>}
        <Text style={styles.label}>Mô tả</Text>
        <TextInput accessibilityLabel="Mô tả" value={description} onChangeText={setDescription}
          editable={!busy} multiline style={[styles.input, styles.multiline]} />
        {issue?.field === 'description' && <Text style={styles.error}>{issue.message}</Text>}
        <Text style={styles.label}>Thời điểm mất</Text>
        <TextInput accessibilityLabel="Thời điểm mất" value={occurredAt} onChangeText={setOccurredAt}
          editable={!busy} placeholder="YYYY-MM-DD HH:mm" style={styles.input} />
        {issue?.field === 'occurredAt' && <Text style={styles.error}>{issue.message}</Text>}
        <Text style={styles.label}>Khu vực mất</Text>
        {location && <Text>{`VNU Xuân Thủy · Bán kính ${location.radiusM} m`}</Text>}
        <Button title={location ? 'Chỉnh sửa khu vực' : 'Chọn khu vực mất'} onPress={() => setStep('location')} disabled={!!busy} />
        {location && <Button title="Bỏ khu vực" onPress={() => setLocation(null)} disabled={!!busy} />}
        <Text style={styles.label}>Ảnh tùy chọn · {uploadIds?.length ?? 0}/5</Text>
        {photoRows}
        <Button title="Thêm ảnh" onPress={addPhotos} disabled={!!busy || (uploadIds?.length ?? 0) >= 5} />
        <Button title="Lưu nháp" onPress={() => run('Đang lưu nháp…', async (api, signal) => {
          await save(api, signal);
          setNotice('Đã lưu nháp.');
        })} disabled={!!busy} />
        <Button title="Xem trước" color="#1E4BDD" onPress={preview} disabled={!!busy} />
        <Button title="Về bảng tin" onPress={back} disabled={!!busy} />
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 24, gap: 12 },
  heading: { color: '#10192C', fontSize: 23, fontWeight: '700' },
  label: { color: '#10192C', fontSize: 15, fontWeight: '600' },
  input: { backgroundColor: '#fff', borderColor: '#D8E3F2', borderWidth: 1, borderRadius: 11, padding: 12, minHeight: 48 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  callout: { padding: 12, borderRadius: 12, backgroundColor: '#EEF5FF', color: '#294782' },
  error: { color: '#A72735', fontSize: 14 },
  card: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: '#fff', borderColor: '#D8E3F2', borderWidth: 1 },
  photo: { height: 130, borderRadius: 8 },
});
