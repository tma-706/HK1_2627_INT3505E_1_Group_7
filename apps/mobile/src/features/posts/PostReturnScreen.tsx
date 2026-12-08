import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/MobileUI';
import { gateway, gatewayFetch } from '../../api/gateway';

import type { components } from './my-posts-api.generated';

type ReturnActions = components['schemas']['ReturnActions'];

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

export default function PostReturnScreen({ token, postId, initialActions, readActions, onBack, onLogin }: {
  token: string; postId: string; initialActions?: ReturnActions;
  readActions?: (signal: AbortSignal) => Promise<ReturnActions | undefined>; onBack: () => void; onLogin: () => void;
}) {
  const [actions, setActions] = useState(initialActions);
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
    setNeedsRefresh(false);
    setBlocked(false);
  });

  useEffect(() => {
    return () => {
      active.current?.abort();
      active.current = null;
    };
    // The screen is keyed to the session and initial target. Gesture refresh uses the current target.
  }, []);

  const disabled = busy || blocked || needsRefresh;
  function write(path: string, method: string, body: unknown, message: string) {
    if (disabled) return;
    void run(async signal => {
      await requestReturn(token, postPath + path, signal, method, body);
      const latest = await readActions?.(signal);
      if (signal.aborted) return;
      setActions(latest);
      setNotice(message);
    }, true);
  }

  function close(reason: string, title: string) {
    Alert.alert(title, 'Bài sẽ rời Bảng tin. Các mục đang chờ hết hiệu lực và hội thoại chỉ còn đọc được.', [
      { text: 'Quay lại', style: 'cancel' },
      { text: 'Xác nhận', onPress: () => write('/closures', 'POST', { reason }, 'Đã cập nhật bài.') },
    ]);
  }

  return <Screen>
    <Header title={actions?.canReopen ? "Mở lại bài" : "Đóng bài"} onBack={onBack} bordered />
    <ScrollView alwaysBounceVertical contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void refresh()} />}
      accessibilityActions={[{ name: 'refresh', label: 'Vuốt xuống để làm mới' }]}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'refresh') void refresh(); }}>
      {notice && <Text accessibilityRole="alert" style={styles.text}>{notice}</Text>}
      {actions?.canClose && <>
        <Text style={styles.text}>Lý do đóng bài</Text>
        <Button title="Đã tìm được bằng cách khác" disabled={disabled} onPress={() => close('resolvedElsewhere', 'Đóng bài?')} />
        <Button title="Đăng nhầm" disabled={disabled} onPress={() => close('postedByMistake', 'Đóng bài?')} />
        <Button title="Không còn nhu cầu" disabled={disabled} onPress={() => close('noLongerNeeded', 'Đóng bài?')} />
      </>}
      {actions?.canReopen && <Button title="Mở lại bài" disabled={disabled} onPress={() =>
        Alert.alert('Mở lại bài?', 'Bài có thể xuất hiện lại và nhận mục mới theo quyền hiện hành.', [
          { text: 'Quay lại', style: 'cancel' },
          { text: 'Tiếp tục', onPress: () => write('/reopenings', 'POST', undefined, 'Đã mở lại bài.') },
        ])} />}
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, flexGrow: 1 },
  text: { color: colors.ink, fontSize: 16 },
});
