import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { isDocumentCategory, type DocumentDetails } from '@lost-found/post-rules/categories';
import { attachDraftPhotos, checkActive, startDocumentPhotoRedactions } from './draft-photos';
import { useDraftPhotos } from './use-draft-photos';
import { postTitle } from './post-category';
import { searchRadius } from '@lost-found/post-rules/geo';
import { dateTimeValue, selectedDateTime, type TimeRange } from './post-time';
import { PostDraftError, postDraftApi, type Draft, type LostInput, type UploadStatus } from './post-draft-api';

type Step = 'details' | 'preview' | 'complete';
type Api = ReturnType<typeof postDraftApi>;
type Issue = { message: string; field?: string; unavailable?: boolean; unknown?: boolean };
export const fields: Record<string, string> = {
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

export function useLostPost({ token, resumeId, onBack, onLogin, onDraftKnown }: {
  token: string; resumeId?: string; onBack: () => void; onLogin: (draftId?: string) => void;
  onDraftKnown: (draftId: string) => void;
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
  const { pendingPhotos, pickingPhotos, photoCount, pickPhotos, removePending } =
    useDraftPhotos(draft?.photoUploadIds.length ?? 0);
  const [issue, setIssue] = useState<Issue>();
  const [busy, setBusy] = useState('');
  const [postId, setPostId] = useState<string>();
  const knownDraft = useRef(resumeId);
  const active = useRef<AbortController | null>(null);
  const verifyBeforeWrite = useRef(false);

  function remember(saved: Draft) {
    if (saved.type !== 'lost' || (knownDraft.current && saved.draftId !== knownDraft.current)) {
      throw new PostDraftError(404);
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
    const timer = setTimeout(() => request.abort(), 45_000 + uploads * 30_000);
    void operation(postDraftApi(token, request.signal), request.signal).catch((error: unknown) => {
      if (active.current !== request) return;
      const status = error instanceof PostDraftError ? error.status : 0;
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
      const field = error instanceof PostDraftError ? error.field : undefined;
      const message = error instanceof PostDraftError && field === 'photos' ? error.message : field && fields[field];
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
      checkActive(signal);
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
  const documentCategory = isDocumentCategory(draft?.categoryId ?? '');
  useEffect(() => {
    if (step === 'complete' || documentCategory || !uploadIds?.length) return;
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
  }, [step, token, uploadIds, documentCategory]);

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
    if (!categoryId) throw new PostDraftError(400, 'categoryId');
    const title = postTitle(categoryId, customTitle, draft);
    if ([...title].length > 100 || !title.trim()) throw new PostDraftError(400, 'title');
    if ([...description].length > 2000 || !description.trim()) {
      throw new PostDraftError(400, 'description');
    }
    const from = selectedDateTime(range.from);
    const to = selectedDateTime(range.to);
    if (!from) throw new PostDraftError(400, 'occurredAt');
    if (!to) throw new PostDraftError(400, 'occurredUntil', 'Chọn ngày và giờ kết thúc.');
    if (to < from) throw new PostDraftError(400, 'occurredUntil');
    const values = { title, description, categoryId, documentDetails: isDocumentCategory(categoryId) ? documentDetails : {}, occurredAt: from.toISOString(), occurredUntil: to.toISOString() };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) {
      const current = await api.draft(id);
      checkActive(signal);
      remember(current);
    }
    const saved = id
      ? await api.update(id, { ...values, location })
      : await api.create({ type: 'lost', ...values, ...(location && { location }) });
    checkActive(signal);
    remember(saved);
    verifyBeforeWrite.current = false;
    return attachDraftPhotos(api, signal, saved, pendingPhotos, remember, photo => removePending(photo.key));
  }

  async function addPhotos() {
    if (active.current || pickingPhotos || photoCount >= 5) return;
    if (issue?.field === 'photos') setIssue(undefined);
    try {
      await pickPhotos();
    } catch {
      setIssue({ field: 'photos', message: 'Chưa mở được thư viện ảnh. Hãy thử lại.' });
    }
  }

  function removePhoto(id: string) {
    if (!draft) return;
    run('Đang gỡ ảnh…', async (api, signal) => {
      const current = verifyBeforeWrite.current ? await api.draft(draft.draftId) : draft;
      checkActive(signal);
      remember(current);
      const saved = current.photoUploadIds.includes(id) ? await api.update(current.draftId, {
        photoUploadIds: current.photoUploadIds.filter(value => value !== id),
      }) : current;
      checkActive(signal);
      verifyBeforeWrite.current = false;
      setPhotos(values => values.filter(photo => photo.uploadId !== id));
      remember(saved);
    });
  }

  function preview() {
    run('Đang chuẩn bị xem trước…', async (api, signal) => {
      const saved = await save(api, signal);
      const current = await api.draft(saved.draftId);
      const images = isDocumentCategory(current.categoryId)
        ? await startDocumentPhotoRedactions(api, current.photoUploadIds)
        : await Promise.all(current.photoUploadIds.map(id => api.photo(id)));
      checkActive(signal);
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
      checkActive(signal);
      if (result.type !== 'lost' || !result.postId) throw new Error('Unexpected saved post');
      setPostId(result.postId);
      setStep('complete');
    }, true);
  }

  function changeCategory(value: string) {
    setCategoryId(value);
    setIssue(undefined);
  }

  return {
    step, draft, busy, issue, postId, back, publish, preview, addPhotos,
    categoryId, changeCategory, customTitle, setCustomTitle, documentDetails, setDocumentDetails,
    location, setLocation, mapInteracting, setMapInteracting, pendingPhotos, pickingPhotos, photoCount, removePending,
    description, setDescription, range, setRange, photos, setPhotos, removePhoto, loadDraft, ready,
  };
}
