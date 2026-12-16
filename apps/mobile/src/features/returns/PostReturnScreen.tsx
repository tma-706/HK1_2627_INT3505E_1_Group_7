import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { gateway, gatewayFetch } from '../../shared/api/gateway';
import type { components } from '../claims/claim-chat-api.generated';

type ReturnActions = components['schemas']['ReturnActions'];
export type ReturnDetails = components['schemas']['ParticipantReturnRequest'];

const returnCopy = {
  owner: {
    start: 'Tôi đã nhận lại đồ', question: 'Bạn đã nhận lại đồ từ người nhặt?',
    waiting: 'Đang chờ người nhặt xác nhận đã trả đồ.',
    ready: 'Người nhặt đã xác nhận trả đồ.',
    confirm: 'Xác nhận tôi đã nhận lại đồ',
  },
  finder: {
    start: 'Tôi đã trả đồ', question: 'Bạn đã trả đồ cho người mất?',
    waiting: 'Đang chờ người mất xác nhận đã nhận đồ.',
    ready: 'Người mất xác nhận đã nhận lại đồ.',
    confirm: 'Xác nhận tôi đã trả đồ',
  },
};


export class PostReturnError extends Error {
  constructor(readonly status: number) { super('Post return request failed'); }
}

export async function requestReturn<T>(token: string, path: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<T> {
  const response = await gatewayFetch(gateway(path), {
    signal, method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new PostReturnError(response.status);
  return response.json();
}

export default function PostReturnScreen({ returnOnly, token, postId, postType, initialActions, initialRequestId, readActions, onBack, onLogin }: {
  returnOnly?: boolean; token: string; postId: string; initialActions?: ReturnActions; initialRequestId?: string;
  postType?: 'found' | 'lost';
  readActions?: (signal: AbortSignal) => Promise<ReturnActions | undefined>; onBack: () => void; onLogin: () => void;
}) {
  const [actions, setActions] = useState(initialActions);
  const [requestId, setRequestId] = useState(initialRequestId ?? initialActions?.activeReturnRequestId ?? null);
  const [details, setDetails] = useState<ReturnDetails>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const active = useRef<AbortController | null>(null);
  const postPath = 'posts/' + encodeURIComponent(postId);

  const run = useCallback(async (operation: (signal: AbortSignal) => Promise<void>, write = false) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice('');
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      await operation(controller.signal);
    } catch (error) {
      if (active.current !== controller) return;
      const status = error instanceof PostReturnError ? error.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setDetails(undefined);
        setActions(undefined);
        setBlocked(true);
        setNotice(status === 401 ? 'Phiên đã hết hạn.' : 'Yêu cầu không khả dụng.');
        if (status === 401) onLogin();
      } else {
        setNeedsRefresh(true);
        setNotice(write ? 'Chưa xác định được kết quả. Vuốt xuống để làm mới.' : 'Chưa đọc được trạng thái. Vuốt xuống để làm mới.');
      }
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }, [onLogin]);

  const refresh = () => run(async signal => {
    const latest = await readActions?.(signal);
    if (signal.aborted) return;
    if (readActions) setActions(latest);
    const id = latest?.activeReturnRequestId ?? (latest?.canStartReturn ? null : requestId);
    if (id) {
      const row = await requestReturn<ReturnDetails>(token, postPath + '/return-requests/' + encodeURIComponent(id), signal);
      if (signal.aborted) return;
      setDetails(row);
      setRequestId(id);
    } else {
      setDetails(undefined);
      setRequestId(null);
    }
    setNeedsRefresh(false);
    setBlocked(false);
  });

  useEffect(() => {
    if (requestId) void refresh();
    return () => {
      active.current?.abort();
      active.current = null;
    };
    // The screen is keyed to the session and initial target. Gesture refresh uses the current target.
  }, []);

  const disabled = busy || blocked || needsRefresh;
  const viewerItemRole = details?.viewerItemRole ?? (postType && actions
    ? (postType === 'found') === actions.isAuthor ? 'finder' : 'owner'
    : undefined);
  const copy = viewerItemRole ? returnCopy[viewerItemRole] : undefined;
  function write(path: string, method: string, body: unknown, message: string) {
    if (disabled) return;
    void run(async signal => {
      const result = await requestReturn<{ returnRequest?: ReturnDetails; activeReturnRequestId?: string | null }>(
        token, postPath + path, signal, method, body);
      if (signal.aborted) return;
      if (result.returnRequest) {
        setRequestId(result.returnRequest.requestId);
        setDetails(result.returnRequest);
      } else if (requestId) {
        const row = await requestReturn<ReturnDetails>(token, postPath + '/return-requests/' + encodeURIComponent(requestId), signal);
        if (signal.aborted) return;
        setDetails(row);
      } else {
        const latest = await readActions?.(signal);
        if (signal.aborted) return;
        setActions(latest);
      }
      setNotice(message);
    }, true);
  }

  function close(reason: string, title: string, explanation?: string) {
    Alert.alert(title, explanation ?? (actions?.canStartReturn
      ? 'Bài đang có người nhận. Nếu đóng, bạn không thể mở lại bài và hội thoại sẽ chuyển sang chỉ đọc.'
      : undefined), [
      { text: 'Quay lại', style: 'cancel' },
      { text: 'Xác nhận', onPress: () => write('/closures', 'POST', { reason },
        reason === 'returnedViaApp' ? '' : 'Đã cập nhật bài.') },
    ]);
  }

  const awaiting = details?.status === 'pending';
  const pendingLabel = awaiting && copy && !details.confirmationExpired
    ? (details.viewerRole === 'initiator' ? copy.waiting : copy.ready)
    : 'Chờ xác nhận trao trả';
  return <Screen>
    <Header title={returnOnly || requestId ? 'Trao trả đồ' : 'Đóng bài và trao trả'} onBack={onBack} />
    <ScrollView alwaysBounceVertical contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void refresh()} />}
      accessibilityActions={[{ name: 'refresh', label: 'Vuốt xuống để làm mới' }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') void refresh(); }}>
      {notice && <Text accessibilityRole="alert" style={styles.text}>{notice}</Text>}
      {!returnOnly && !details && !requestId && actions?.canClose && <>
        <Text style={styles.text}>Lý do đóng bài</Text>
        <Button title="Đã tìm được bằng cách khác" disabled={disabled} onPress={() => close('resolvedElsewhere', 'Đóng bài?')} />
        <Button title="Đăng nhầm" disabled={disabled} onPress={() => close('postedByMistake', 'Đóng bài?')} />
        <Button title="Không còn nhu cầu" disabled={disabled} onPress={() => close('noLongerNeeded', 'Đóng bài?')} />
      </>}
      {!returnOnly && !requestId && actions?.canReopen && <Button title="Mở lại bài" disabled={disabled}
        onPress={() => write('/reopenings', 'POST', undefined, 'Đã mở lại bài.')} />}
      {!requestId && actions?.canStartReturn && copy && <Button title={copy.start} disabled={disabled}
        onPress={() => close('returnedViaApp', copy.question, 'Bài sẽ tạm ẩn. Bên còn lại có 72 giờ để xác nhận. Khi hoàn tất, hội thoại chuyển sang chỉ đọc.')} />}
      {returnOnly && !requestId && !actions?.canStartReturn && !notice && !busy &&
        <Text style={styles.text}>Hiện không thể bắt đầu trao trả. Quay lại hội thoại để xem trạng thái mới.</Text>}
      {details && <>
        <Text style={styles.text}>{details.status === 'confirmed' ? 'Đã trao trả' : details.status === 'cancelled' ? 'Đã hủy yêu cầu trao trả' : pendingLabel}</Text>
        {awaiting && <>
          <Text style={styles.text}>{`Hạn xác nhận: ${new Date(details.confirmationDueAt).toLocaleString('vi-VN')}`}</Text>
          {details.confirmationExpired && <Text style={styles.text}>Đã hết hạn xác nhận. Hai bên có thể đồng ý hủy yêu cầu rồi bắt đầu lại.</Text>}
          {details.needsReview && <Text style={styles.text}>Cần xem xét.</Text>}
          {details.viewerRole === 'counterpart' && details.canConfirm && <Button title={copy?.confirm ?? 'Xác nhận hoàn tất trao trả'}
            disabled={disabled} onPress={() => write('/return-confirmations', 'POST', { requestId }, 'Đã trao trả.')} />}
          <Text style={styles.text}>{details.myCancellationConsent === true
            ? 'Bạn đã đồng ý hủy' : details.myCancellationConsent === false ? 'Bạn không đồng ý hủy' : 'Bài chỉ mở lại khi cả hai bên đồng ý hủy.'}</Text>
          {details.otherCancellationConsent === true && <Text style={styles.text}>Bên còn lại đã đồng ý hủy.</Text>}
          {[true, false].map(agreed => <Button key={String(agreed)} title={agreed ? 'Đồng ý hủy' : 'Không đồng ý'}
            disabled={disabled || details.myCancellationConsent === agreed}
            onPress={() => write('/return-requests/' + encodeURIComponent(details.requestId) + '/my-cancellation',
              'PUT', { agreed }, 'Đã ghi nhận ý kiến.')} />)}
        </>}
      </>}
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 12, flexGrow: 1 },
  text: { color: colors.ink, fontSize: 16 },
});
