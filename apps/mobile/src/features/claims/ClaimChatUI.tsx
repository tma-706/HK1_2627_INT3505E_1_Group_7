import { Alert } from 'react-native';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';
import { ClaimChatError, type ClaimSummary } from './claim-chat-api';

export function requestError(error: unknown, fallback: string) {
  if (!(error instanceof ClaimChatError)) return fallback;
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (error.status === 403) return 'Tài khoản không có quyền thực hiện thao tác này.';
  if (error.status === 404) return 'Mục này không còn khả dụng.';
  if (error.status === 422) return 'Câu hỏi đã thay đổi. Hãy tải lại yêu cầu.';
  if (error.status === 429 || error.code === 'CLAIM_ATTEMPT_LIMIT') return 'Bạn đã dùng hết lượt gửi yêu cầu.';
  return fallback;
}

export function deniedStatus(error: unknown) {
  if (!(error instanceof ClaimChatError)) return undefined;
  return error.status === 401 || error.status === 403 || error.status === 404 ? error.status : undefined;
}

export function displayTime(value: string, timeStyle: 'short' | 'medium' = 'short') {
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle });
}

export function conversationDate(value: string, now = new Date()) {
  const date = new Date(value);
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : date.toLocaleDateString('vi-VN', {
      day: '2-digit', month: '2-digit', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
    });
}

export function useHardwareBack(onBack: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [enabled, onBack]);
}

export function Page({ title, onBack, action, children, active = true, refresh }: {
  title: string; onBack: () => void; action?: ReactNode; children: ReactNode;
  active?: boolean; refresh?: { run: () => void; pending: boolean; disabled?: boolean };
}) {
  useHardwareBack(onBack, active);
  return <Screen>
    <Header title={title} onBack={onBack} action={action} />
    <ScrollView keyboardShouldPersistTaps="handled" alwaysBounceVertical={Boolean(refresh)}
      contentContainerStyle={[styles.content, refresh && styles.refreshContent]}
      refreshControl={refresh && <RefreshControl refreshing={refresh.pending} onRefresh={refresh.run}
        enabled={!refresh.disabled} colors={[colors.accent]} tintColor={colors.accent} />}
      accessibilityActions={refresh && !refresh.disabled ? [{ name: 'refresh', label: 'Làm mới' }] : undefined}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'refresh' && !refresh?.disabled) refresh?.run();
      }}>
      {children}
    </ScrollView>
  </Screen>;
}

export function ReadStatus({ loading, error, refresh, fallback, retryButton = true }: {
  loading: boolean; error?: Error; refresh: () => void; fallback: string;
  retryButton?: boolean;
}) {
  return <>
    {loading && <ActivityIndicator accessibilityLabel="Đang tải" color={colors.accent} />}
    {error && <>
      <Text accessibilityRole="alert" style={styles.error}>{requestError(error, fallback)}</Text>
      {retryButton && <Button title="Tải lại" onPress={refresh} disabled={loading} />}
    </>}
  </>;
}

export const styles = StyleSheet.create({
  content: { padding: 18, paddingBottom: 28, gap: 14 },
  refreshContent: { flexGrow: 1 },
  card: { padding: 16, borderRadius: 18, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, gap: 9 },
  heading: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.error, fontSize: 15, lineHeight: 21 },
  input: { color: colors.ink, minHeight: 64, textAlignVertical: 'top', backgroundColor: colors.surface,
    borderRadius: 13, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 16 },
});

export function showConversationActions(onCancelMatch: () => void) {
  Alert.alert('Thao tác hội thoại', undefined, [
    { text: 'Quay lại', style: 'cancel' },
    { text: 'Hủy ghép cặp', style: 'destructive', onPress: () => {
      Alert.alert('Hủy ghép cặp?', 'Hai bên vẫn đọc được tin nhắn cũ. Bài đăng vẫn mở.', [
        { text: 'Quay lại', style: 'cancel' },
        { text: 'Hủy ghép cặp', style: 'destructive', onPress: onCancelMatch },
      ], { cancelable: true });
    } },
  ], { cancelable: true });
}

export const claimStatusLabel: Record<ClaimSummary['status'], string> = {
  pending: 'Đang chờ', approved: 'Đã chấp nhận', rejected: 'Đã từ chối',
  withdrawn: 'Đã rút', expired: 'Hết hạn', superseded: 'Hết hiệu lực',
};

export const claimListStyles = StyleSheet.create({
  content: { flexGrow: 1, paddingTop: 8 },
  status: { padding: 18 },
  row: { minHeight: 80, padding: 18, gap: 12, flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pressed: { backgroundColor: colors.soft },
  title: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.soft },
  metadata: { alignItems: 'flex-end', gap: 4, maxWidth: '42%' },
});
