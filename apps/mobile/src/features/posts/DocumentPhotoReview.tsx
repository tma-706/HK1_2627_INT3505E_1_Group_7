import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import SignedPreviewImage from '../../shared/ui/SignedPreviewImage';
import { imageFailure } from '../media/image-upload';
import { postDraftApi, type UploadStatus } from './post-draft-api';

/** Draft-only review. SignedPreviewImage retains the bitmap while status polling refreshes URLs. */
export default function DocumentPhotoReview({ token, ids, onPhotos }: {
  token: string; ids: string[]; onPhotos: (photos: UploadStatus[]) => void;
}) {
  const [photos,setPhotos] = useState<UploadStatus[]>([]), [busy,setBusy] = useState(''), [error,setError] = useState('');
  const callback = useRef(onPhotos); callback.current = onPhotos;
  const controller = useRef<AbortController | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const key = ids.join(',');
  useEffect(() => {
    const request = new AbortController(); controller.current = request;
    let timer: ReturnType<typeof setTimeout>;
    const api = postDraftApi(token, request.signal);
    async function refresh() {
      const values = await Promise.all(ids.map(id => api.photo(id)));
      if (!request.signal.aborted) { setPhotos(values); callback.current(values); }
    }
    refreshRef.current = refresh;
    async function poll() {
      try { await refresh(); } catch { /* transient status failures retain the current review */ }
      if (!request.signal.aborted) timer = setTimeout(poll, 2000);
    }
    void poll();
    return () => { request.abort(); clearTimeout(timer); controller.current = null; };
  },[token,key]);
  async function action(photo: UploadStatus, approve = false) {
    if (busy || !controller.current) return;
    setBusy(photo.uploadId); setError('');
    try {
      const api = postDraftApi(token,controller.current.signal);
      if (approve && photo.documentProcessing) await api.approvePhoto(photo.uploadId,photo.documentProcessing.jobId);
      else await api.redactPhoto(photo.uploadId);
      await refreshRef.current();
    } catch { if (!controller.current?.signal.aborted) setError('Chưa xử lý được ảnh. Kiểm tra kết nối hoặc tải lại trạng thái.'); }
    finally { setBusy(''); }
  }
  const labels = {queued:'Đang chờ che ảnh',processing:'Đang tự động che ảnh',needsReview:'Cần kiểm tra ảnh đã che',
    approved:'Đã duyệt ảnh che',blocked:'Ảnh chưa đủ rõ để che an toàn. Hãy chụp rõ hơn hoặc tách các thẻ thành ảnh riêng.',failed:'Xử lý thất bại, có thể thử lại.'};
  return <View style={{gap:12}}>
    <Text style={{fontWeight:'700'}}>Kiểm tra ảnh giấy tờ đã che</Text>
    <Text>Kiểm tra mã số, địa chỉ, chip và ký hiệu contactless/NFC đã được che trước khi xác nhận. Họ tên và ngày sinh vẫn được giữ theo chính sách hiện tại.</Text>
    {error && <Text accessibilityRole="alert" style={{color:colors.error}}>{error}</Text>}
    {ids.map((id,index) => {
      const photo = photos.find(p => p.uploadId === id), job = photo?.documentProcessing;
      const canRedact = photo?.status === 'processing' || photo?.status === 'ready';
      const status = photo && imageFailure(photo.status);
      const label = status || (job ? labels[job.status] : canRedact ? 'Chưa thể bắt đầu che ảnh' : 'Đang kiểm tra trạng thái ảnh');
      return <View key={id} style={{gap:8,padding:12,borderWidth:1,borderColor:colors.border,borderRadius:12}}>
        <Text accessibilityLiveRegion="polite">Ảnh {index+1} · {label}</Text>
        {job?.previewUrl && <SignedPreviewImage resourceKey={`${id}:${job.jobId}`} uri={job.previewUrl} resizeMode="contain" style={{height:250,width:'100%'}} accessibilityLabel="Ảnh giấy tờ đã che" />}
        {job?.reviewReasons.length ? <Text>OCR có điểm chưa chắc chắn; cần kiểm tra kỹ toàn bộ ảnh.</Text> : null}
        {canRedact && (!job || job.status === 'failed') && <Button title="Thử che lại" disabled={!!busy} onPress={() => void action(photo)} />}
        {job?.status === 'needsReview' && <Button title="Đã kiểm tra, dùng ảnh đã che" disabled={!!busy} onPress={() => photo && void action(photo,true)} />}
      </View>;
    })}
  </View>;
}
