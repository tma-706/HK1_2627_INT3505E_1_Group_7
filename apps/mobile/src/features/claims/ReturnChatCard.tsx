import { Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors } from '../../shared/MobileUI';
import { displayTime, styles } from './ClaimChatUI';
import type { ReturnEffect, ReturnRequest } from './claim-chat-api';

export type ReturnDialog = ReturnEffect | 'cancel' | 'report';

export function ReturnChatCard({ value, confirmationNeeded, itemKind, disabled, open }: {
  value: ReturnRequest; confirmationNeeded: boolean; itemKind: string;
  disabled: boolean; open: (dialog: ReturnDialog) => void;
}) {
  const counterpart = value.viewerRole === 'owner' ? 'người nhặt' : 'người mất';
  const closed = {
    confirmed: ['Đã trao trả', `Bài đã rời Bảng tin. Các ${itemKind} khác còn chờ đã hết hiệu lực. Các hội thoại chỉ đọc.`],
    expired: ['Đã hết hạn trao trả', `Chưa đủ xác nhận trước hạn. Bài vẫn mở và các ${itemKind} giữ chờ đã hết hiệu lực.`],
    cancelled: ['Đã hủy cuộc trao trả', value.cancelledBy === value.viewerRole
      ? 'Bạn đã hủy cuộc trao trả.' : value.cancelledBy ? `${value.cancelledBy === 'owner' ? 'Người mất' : 'Người nhặt'} đã hủy cuộc trao trả.` : 'Cuộc trao trả đã kết thúc.'],
    legacyUnresolved: ['Cuộc trao trả đã kết thúc', 'Bạn vẫn có thể xem lịch sử hội thoại.'],
  };
  const outcome = value.status === 'pending' ? undefined : closed[value.status];
  return <View style={[styles.card, layout.card]} accessibilityLiveRegion="polite">
    <Text style={styles.heading}>{outcome?.[0] ?? (value.myConfirmed ? `Đang chờ ${counterpart} xác nhận`
      : confirmationNeeded ? 'Cần bạn xác nhận' : 'Đang trao trả')}</Text>
    {outcome && <Text style={styles.body}>{outcome[1]}</Text>}
    {value.status === 'cancelled' && <Text style={styles.muted}>Bạn vẫn xem được tin nhắn cũ.</Text>}
    {value.otherConfirmed && value.canConfirm && <Text style={styles.body}>
      {value.viewerRole === 'owner' ? 'Người nhặt đã xác nhận trả đồ.' : 'Người mất đã xác nhận nhận đồ.'}
    </Text>}
    {(!outcome || value.status === 'expired') && <Text style={styles.muted}>
      {outcome ? 'Hết hạn lúc' : 'Hạn xác nhận'} · {displayTime(value.confirmationDueAt)}
    </Text>}
    {value.canConfirm && <Button title="Xác nhận trao trả" tone="primary" disabled={disabled}
      onPress={() => open(value.otherConfirmed ? 'complete' : 'invite')} />}
    {value.canCancel && <Button title="Hủy cuộc trao trả" disabled={disabled} onPress={() => open('cancel')} />}
  </View>;
}

export function ReturnChatDialog({ dialog, value, itemName, itemKind, busy, compare, receipt, note, setNote, dismiss, submit }: {
  dialog: ReturnDialog; value: ReturnRequest; itemName: string; itemKind: string; busy: boolean;
  compare: boolean; receipt?: ReturnRequest['myDisputeReceipt']; note: string; setNote: (note: string) => void;
  dismiss: () => void; submit: () => void;
}) {
  const finder = value.viewerRole === 'finder';
  const reporting = dialog === 'report';
  const cancelling = dialog === 'cancel';
  const title = reporting ? 'Báo cáo tranh chấp' : cancelling ? 'Hủy cuộc trao trả này?'
    : `Bạn đã ${finder ? 'trả' : 'nhận lại'} ${itemName}?`;
  const effect = cancelling
    ? `Chat sẽ chuyển sang chỉ đọc và bài vẫn mở. Các ${itemKind} còn hợp lệ quay về Chờ duyệt. ${finder ? 'Người mất' : 'Người nhặt'} sẽ nhận thông báo.`
    : dialog === 'complete'
      ? `Hoàn tất trao trả. Bài rời Bảng tin, các ${itemKind} còn chờ hết hiệu lực và các hội thoại chuyển sang chỉ đọc.`
      : 'Bên kia nhận lời mời xác nhận ngay. Hai bạn vẫn nhắn được trong lúc chờ.';
  return <Modal transparent animationType="fade" onRequestClose={busy ? () => {} : dismiss}>
    <View style={layout.overlay}>
      <View style={layout.sheet} accessibilityViewIsModal>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={layout.content}>
          <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
          {reporting ? receipt
            ? <Text accessibilityRole="alert" style={styles.body}>Đã gửi báo cáo · {displayTime(receipt.createdAt)}</Text>
            : <>
              <Text style={styles.body}>Thông tin sẽ được chuyển cho quản trị. Trạng thái trao trả giữ nguyên.</Text>
              <TextInput multiline maxLength={4000} editable={!busy} style={styles.input}
                accessibilityLabel="Ghi chú báo cáo" placeholder="Ghi chú (không bắt buộc)" value={note} onChangeText={setNote} />
            </>
            : <>
              {compare && <Text accessibilityRole="alert" style={styles.body}>
                Đối tác vừa xác nhận. Hãy xem lại hệ quả trước khi tiếp tục.
              </Text>}
              {!cancelling && <Text style={styles.muted}>Hạn xác nhận · {displayTime(value.confirmationDueAt)}</Text>}
              <View style={layout.effect}><Text style={styles.body}>{effect}</Text></View>
            </>}
          <View style={layout.actions}>
            <View style={layout.button}><Button title={receipt && reporting ? 'Về hội thoại' : cancelling ? 'Hủy thao tác' : 'Hủy'}
              disabled={busy} onPress={dismiss} /></View>
            {(!reporting || !receipt) && <View style={layout.button}>
              <Button title={reporting ? 'Gửi báo cáo' : 'Tiếp tục'} tone="primary" disabled={busy} onPress={submit} />
            </View>}
          </View>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const layout = StyleSheet.create({
  card: { marginHorizontal: 14, marginBottom: 8 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006' },
  sheet: { maxHeight: '85%', backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  content: { padding: 18, gap: 12 },
  effect: { padding: 12, borderRadius: 12, backgroundColor: colors.soft },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { flexGrow: 1, flexBasis: 140 },
});
