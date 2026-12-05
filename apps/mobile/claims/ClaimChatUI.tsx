import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, colors, Header, Screen } from '../MobileUI';
import { ClaimChatError } from '../claim-chat-api';
import { gatewayReadTimeoutMs } from '../identity-api';

export async function withRequestTimeout<T>(controller: AbortController, timeout: number,
  run: (signal: AbortSignal) => Promise<T>) {
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const value = await run(controller.signal);
    if (controller.signal.aborted) throw new Error('Yêu cầu đã dừng.');
    return value;
  } finally {
    clearTimeout(timer);
  }
}

export function useRead<T>(read: (signal: AbortSignal) => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    void withRequestTimeout(controller, gatewayReadTimeoutMs, read).then(result => {
      if (active) setValue(result);
    }).catch((failure: Error) => {
      if (!active) return;
      setError(failure);
      setValue(undefined);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [read, revision]);
  return { value, error, loading, refresh: () => setRevision(value => value + 1) };
}

export function useWrite() {
  const pendingRequest = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => () => {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
  }, []);
  function write<T>(run: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void, fail: (error: unknown) => void) {
    if (pendingRequest.current) return;
    const controller = new AbortController();
    pendingRequest.current = controller;
    setPending(true);
    void withRequestTimeout(controller, 20_000, run).then(result => {
      if (pendingRequest.current === controller) receive(result);
    }, error => {
      if (pendingRequest.current === controller) fail(error);
    }).finally(() => {
      if (pendingRequest.current !== controller) return;
      pendingRequest.current = null;
      setPending(false);
    });
  }
  return { write, pending };
}

export function requestError(error: unknown, fallback: string) {
  if (!(error instanceof ClaimChatError)) return fallback;
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (error.status === 403) return 'Tài khoản không có quyền thực hiện thao tác này.';
  if (error.status === 404) return 'Mục này không còn khả dụng.';
  if (error.status === 422) return 'Câu hỏi đã thay đổi. Hãy tải lại yêu cầu.';
  if (error.status === 429 || error.code === 'CLAIM_ATTEMPT_LIMIT') return 'Bạn đã dùng hết lượt gửi yêu cầu.';
  return fallback;
}

export function displayTime(value: string) {
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

export function useHardwareBack(onBack: () => void) {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack]);
}

export function Page({ title, onBack, action, children }: {
  title: string; onBack: () => void; action?: ReactNode; children: ReactNode;
}) {
  useHardwareBack(onBack);
  return <Screen>
    <Header title={title} onBack={onBack} action={action} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {children}
    </ScrollView>
  </Screen>;
}

export function ReadStatus({ loading, error, refresh, fallback }: {
  loading: boolean; error?: Error; refresh: () => void; fallback: string;
}) {
  return <>
    {loading && <ActivityIndicator accessibilityLabel="Đang tải" color={colors.accent} />}
    {error && <>
      <Text accessibilityRole="alert" style={styles.error}>{requestError(error, fallback)}</Text>
      <Button title="Tải lại" onPress={refresh} disabled={loading} />
    </>}
  </>;
}

export const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 28, gap: 14 },
  card: { padding: 16, borderRadius: 18, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, gap: 9 },
  heading: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.error, fontSize: 15, lineHeight: 21 },
  input: { color: colors.ink, minHeight: 64, textAlignVertical: 'top', backgroundColor: colors.surface,
    borderRadius: 13, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 16 },
});
