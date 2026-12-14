import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import type { Conversation, HandoverStep } from './claim-chat-api';
import { conversationColors } from './ConversationDesign';

const copy = {
  identify: { title: 'Đây là đồ của bạn?', description: 'Bài vẫn đang nhận yêu cầu.', action: 'Đồ của tôi' },
  awaitOwner: { title: 'Đang trao đổi', description: 'Bài vẫn đang nhận yêu cầu.' },
  awaitFinder: { title: 'Bạn đã xác nhận đồ của mình', description: 'Đang chờ người nhặt đồng ý trả đồ.' },
  agreeToReturn: { title: 'Người mất đã xác nhận đồ của mình', action: 'Đồng ý trả đồ' },
  awaitReceipt: { title: 'Đã đồng ý trả đồ', description: 'Bài đã ẩn và ngừng nhận yêu cầu. Chờ người mất xác nhận đã nhận đồ.' },
  confirmReceipt: { title: 'Người nhặt đã đồng ý trả đồ', description: 'Chỉ xác nhận khi bạn đã nhận đồ.', action: 'Đã nhận được đồ' },
  receiptExpired: { title: 'Đã hết hạn xác nhận', description: 'Mở Chi tiết trao trả để xem cách xử lý.' },
} satisfies Record<NonNullable<Conversation['handoverStage']>, { title: string; description?: string; action?: string }>;

export function ConversationHandover({ stage, pending, error, onAction }: {
  stage: NonNullable<Conversation['handoverStage']>; pending: boolean; error?: string; onAction: (step: HandoverStep) => void;
}) {
  const status: { title: string; description?: string; action?: string } = copy[stage];
  const action = stage === 'identify' || stage === 'agreeToReturn' || stage === 'confirmReceipt' ? stage : undefined;
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>{status.title}</Text>
    {!!status.description && <Text style={styles.description}>{status.description}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {action && <Button title={status.action!} tone="primary" disabled={pending} onPress={() => onAction(action)} />}
  </View>;
}

export function AgreeToReturnSheet({ visible, pending, onClose, onConfirm, error }: {
  visible: boolean; pending: boolean; onClose: () => void; onConfirm: () => void; error?: string;
}) {
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={pending ? undefined : onClose}>
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} disabled={pending} onPress={onClose} accessible={false} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.handle} accessible={false} />
        <Text accessibilityRole="header" style={styles.title}>Đồng ý trả đồ?</Text>
        <Text style={styles.description}>Bài sẽ ẩn và ngừng nhận yêu cầu. Các cặp khác của món đồ này sẽ bị hủy.</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Button title={pending ? 'Đang xác nhận…' : 'Đồng ý trả đồ'} tone="primary" onPress={onConfirm} disabled={pending} />
        <Button title="Quay lại" tone="plain" onPress={onClose} disabled={pending} />
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 8, padding: 14, gap: 8, borderRadius: 16, backgroundColor: colors.surface },
  title: { fontSize: 16, fontWeight: '700', color: conversationColors.ink },
  description: { fontSize: 14, color: conversationColors.muted, lineHeight: 20 },
  error: { fontSize: 14, color: colors.error },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 20, paddingBottom: 30, gap: 12 },
  handle: { alignSelf: 'center', width: 35, height: 4, borderRadius: 4, backgroundColor: colors.border },
});
