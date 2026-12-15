import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { isDocumentCategory, type DocumentDetails } from '@lost-found/post-rules/categories';
import { attachDraftPhotos, checkActive, startDocumentPhotoRedactions } from './draft-photos';
import { useDraftPhotos } from './use-draft-photos';
import { postTitle } from './post-category';
import { dateTimeValue, selectedDateTime, type DateTimeValue } from './post-time';
import { postDraftApi, PostDraftError, type Draft, type FoundInput, type Review, type UploadStatus } from './post-draft-api';

type Step = 'details' | 'questions' | 'preview' | 'complete';
type SessionApi = ReturnType<typeof postDraftApi>;
type Issue = { message: string; field?: string; unknown?: boolean; denied?: boolean; loginRequired?: boolean };
export const fieldMessages: Record<string, string> = {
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

export function useFoundPost({ token, resumeId, resumeQuestions, onBack, onLogin, onDraftKnown }: {
  token: string; resumeId?: string; resumeQuestions?: boolean; onBack: () => void;
  onLogin: (draftId?: string, editQuestions?: boolean) => void;
  onDraftKnown: (draftId: string) => void;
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
  const { pendingPhotos, pickingPhotos, photoCount, pickPhotos, removePending, clearPending } =
    useDraftPhotos(draft?.photoUploadIds.length ?? 0);
  const [statuses, setStatuses] = useState<UploadStatus[]>([]);
  const [review, setReview] = useState<Review>();
  const [textEdit, setTextEdit] = useState<{ titlePreview: string; descriptionPreview: string; publicLocationLabelPreview?: string | null }>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Issue>();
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
    clearPending();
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
    void action(postDraftApi(token, controller.signal), controller.signal).catch((error: unknown) => {
      if (active.current !== controller) return;
      const status = error instanceof PostDraftError ? error.status : 0;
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
      const field = error instanceof PostDraftError ? error.field : undefined;
      setIssue({ field, message: (field && fieldMessages[field]) || (error instanceof PostDraftError && (field === 'photos' || status < 500)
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
      if (resumeQuestions) {
        if (isDocumentCategory(saved.categoryId)) await startDocumentPhotoRedactions(api, saved.photoUploadIds);
        checkActive(signal);
        setStep('questions');
      }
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
    if (!categoryId) throw new PostDraftError(400, 'categoryId');
    const title = postTitle(categoryId, customTitle, draft);
    if (!title.trim() || [...title].length > 100) throw new PostDraftError(400, 'title');
    const selected = selectedDateTime(occurredAt);
    if (!selected) throw new PostDraftError(400, 'occurredAt');
    const base = { title, categoryId, documentDetails: isDocumentCategory(categoryId) ? documentDetails : {}, occurredAt: selected.toISOString(), privateNote, publicLocationLabel: publicLocationLabel.trim() };
    const id = knownDraft.current;
    if (id && verifyBeforeWrite.current) await api.draft(id);
    const saved = id
      ? await api.update(id, { ...base, location })
      : await api.create({ type: 'found', ...base, description: '',
        custody: 'heldByFinder', ...(location && { location }) });
    checkActive(signal);
    verifyBeforeWrite.current = false;
    remember(saved);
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
    const api = postDraftApi(token, request.signal);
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
  const previewPhotos = (isDocumentCategory(draft?.categoryId ?? '') ? [] : uploadIds ?? []).flatMap((imageId, index) => {
    const photo = statuses.find(value => value.uploadId === imageId);
    const url = photo?.previewUrl;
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

  function continueToQuestions() {
    run(async (api, signal) => {
      const saved = await save(api, signal);
      if (isDocumentCategory(saved.categoryId)) await startDocumentPhotoRedactions(api, saved.photoUploadIds);
      checkActive(signal);
      setStep('questions');
    }, false, pendingPhotos.length);
  }

  function loadOriginalText() {
    if (!draft || !review) return;
    run(async (api, signal) => {
      const original = await api.originalText(draft.draftId, review.reviewId);
      checkActive(signal);
      setTextEdit({ titlePreview: original.title, descriptionPreview: original.description, publicLocationLabelPreview: original.publicLocationLabel ?? null });
    });
  }

  const loginForQuestions = () => onLogin(knownDraft.current, true);

  function changeCategory(value: string) {
    setCategoryId(value);
    setIssue(undefined);
  }

  return {
    step, draft, busy, issue, postId, back, publish, preview, addPhotos,
    categoryId, changeCategory, customTitle, setCustomTitle, documentDetails, setDocumentDetails,
    location, setLocation, mapInteracting, setMapInteracting, pendingPhotos, pickingPhotos, photoCount, removePending,
    privateNote, setPrivateNote, publicLocationLabel, setPublicLocationLabel, occurredAt, setOccurredAt,
    statuses, setStatuses, omitPhoto, review, previewPhotos, readyToPublish, textEdit, setTextEdit, saveTextMask,
    continueToQuestions, loadOriginalText, denyDraft, loginForQuestions,
  };
}
