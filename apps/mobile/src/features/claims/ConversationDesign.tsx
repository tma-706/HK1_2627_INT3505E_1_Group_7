import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Icon } from '../../shared/ui/MobileUI';
import { ItemThumbnail } from './ConversationItem';

export const conversationColors = {
  canvas: '#FCF6F7', card: '#F5E9ED', selected: '#F2DCE4',
  ink: '#25131F', muted: '#584A50', wine: '#98113F', border: '#E6BBCB',
};

export function ConversationPhoto({ uri, size }: { uri?: string; size: number }) {
  return <View style={[design.photo, { width: size, height: size }]}>
    <Icon name="item" color={conversationColors.wine} />
    <View style={StyleSheet.absoluteFill}><ItemThumbnail url={uri} size={size} /></View>
  </View>;
}

export function ConversationIconButton({ label, onPress, children, disabled }: {
  label: string; onPress: () => void; children: ReactNode; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [design.iconButton, (pressed || disabled) && design.pressed]}>
    {children}
  </Pressable>;
}

export function ConversationHeader({ title, photo, onBack, children }: {
  title: string; photo?: { uri?: string }; onBack: () => void; children?: ReactNode;
}) {
  return <View style={design.header}>
    <ConversationIconButton label="Quay lại" onPress={onBack}><View style={design.back}>
      <View style={design.backArrow} /><View style={design.backLine} />
    </View></ConversationIconButton>
    {photo && <ConversationPhoto uri={photo.uri} size={48} />}
    <Text accessibilityRole="header" numberOfLines={1} style={design.title}>{title}</Text>
    {children}
  </View>;
}

export function ConversationPopover({ children }: { children: ReactNode }) {
  return <View style={design.popover}>
    <View style={design.pointer} />
    {children}
  </View>;
}

export function HandoverIcon({ awaiting }: { awaiting?: boolean }) {
  return <View accessible={false} style={design.tray}>
    <View style={design.trayTop} />
    <View style={[design.traySide, design.traySideLeft]} />
    <View style={[design.traySide, design.traySideRight]} />
    <View style={design.trayBase} />
    <View style={design.trayNotch} />
    {awaiting && <View style={design.attention}><Text style={design.attentionMark}>!</Text></View>}
  </View>;
}

export function HandoverOption({ label, onPress, disabled, positive }: {
  label: string; onPress: () => void; disabled?: boolean; positive?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [design.option, positive && design.positiveOption, (pressed || disabled) && design.pressed]}>
    <Text style={[design.optionText, positive && design.positiveOptionText]}>{label}</Text>
  </Pressable>;
}

export function HandoverDeclineConfirmation({ visible, onClose, onConfirm, pending, disabled, error }: {
  visible: boolean; onClose: () => void; onConfirm: () => void; pending: boolean; disabled?: boolean; error?: string;
}) {
  return <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
    <View style={design.modal}>
      <View accessibilityViewIsModal style={[design.dialog, design.declineDialog]}>
        <View style={design.closeRow}>
          <ConversationIconButton label="Đóng thông báo" onPress={onClose} disabled={pending}>
            <Text style={design.closeMark}>×</Text>
          </ConversationIconButton>
        </View>
        <Text style={[design.dialogBody, design.declineCopy]}>
          Bạn sẽ được huỷ ghép cặp và không còn có thể tương tác với người này
        </Text>
        {error && <Text accessibilityRole="alert" style={design.declineCopy}>{error}</Text>}
        <Button title={pending ? 'Đang huỷ…' : 'Huỷ ghép cặp'} tone="primary" disabled={pending || disabled} onPress={onConfirm} />
      </View>
    </View>
  </Modal>;
}

export function MatchConfirmation({ visible, onClose, onConfirm }: {
  visible: boolean; onClose: () => void; onConfirm: () => void;
}) {
  return <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
    <View style={design.modal}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      <View accessibilityViewIsModal style={design.dialog}>
        <Text accessibilityRole="header" style={design.dialogTitle}>Hủy ghép cặp?</Text>
        <Text style={design.dialogBody}>Hai bên vẫn đọc được tin nhắn cũ. Bài đăng vẫn mở.</Text>
        <View style={design.dialogActions}>
          <Pressable accessibilityRole="button" onPress={onClose} style={[design.dialogButton, design.outline]}>
            <Text style={design.outlineText}>Quay lại</Text>
          </Pressable>
          <View style={design.confirm}><Button tone="primary" title="Hủy ghép cặp" onPress={onConfirm} /></View>
        </View>
      </View>
    </View>
  </Modal>;
}

const design = StyleSheet.create({
  photo: { borderRadius: 11, overflow: 'hidden', backgroundColor: conversationColors.selected,
    alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8, gap: 8 },
  title: { flex: 1, color: conversationColors.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.35 },
  iconButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
  back: { width: 23, height: 22, justifyContent: 'center' },
  backArrow: { position: 'absolute', width: 12, height: 12, left: 2, borderBottomWidth: 2,
    borderLeftWidth: 2, borderColor: conversationColors.wine, transform: [{ rotate: '45deg' }] },
  backLine: { width: 22, height: 2, backgroundColor: conversationColors.wine, borderRadius: 1, marginLeft: 2 },
  popover: { alignSelf: 'flex-end', width: '100%', maxWidth: 310, marginRight: 12,
    marginTop: 9, borderWidth: 1, borderColor: conversationColors.wine, borderRadius: 18,
    backgroundColor: conversationColors.canvas, padding: 12, gap: 8 },
  pointer: { position: 'absolute', top: -7, right: 16, width: 12, height: 12,
    borderTopWidth: 1, borderLeftWidth: 1, borderColor: conversationColors.wine,
    backgroundColor: conversationColors.canvas, transform: [{ rotate: '45deg' }] },
  tray: { width: 34, height: 28 },
  trayTop: { position: 'absolute', left: 7, right: 7, top: 3, height: 2, borderRadius: 1,
    backgroundColor: conversationColors.wine },
  traySide: { position: 'absolute', top: 3, width: 2, height: 15, borderRadius: 1,
    backgroundColor: conversationColors.wine },
  traySideLeft: { left: 4, transform: [{ rotate: '23deg' }] },
  traySideRight: { right: 4, transform: [{ rotate: '-23deg' }] },
  trayBase: { position: 'absolute', left: 1, right: 1, bottom: 1, height: 12, borderWidth: 2,
    borderColor: conversationColors.wine, borderRadius: 4 },
  trayNotch: { position: 'absolute', alignSelf: 'center', top: 14, width: 11, height: 6,
    borderColor: conversationColors.wine, borderWidth: 2, borderTopWidth: 0, borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3, backgroundColor: conversationColors.canvas },
  attention: { position: 'absolute', right: -4, top: -6, minWidth: 16, height: 16, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', backgroundColor: conversationColors.wine },
  attentionMark: { color: '#fff', fontSize: 12, lineHeight: 14, fontWeight: '800', includeFontPadding: false },
  option: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 13,
    borderWidth: 1, borderColor: conversationColors.border, paddingHorizontal: 10, paddingVertical: 8 },
  positiveOption: { backgroundColor: conversationColors.selected, borderColor: conversationColors.selected },
  optionText: { color: conversationColors.ink, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  positiveOptionText: { color: conversationColors.wine },
  declineDialog: { paddingTop: 5, gap: 16 },
  closeRow: { marginRight: -10, alignSelf: 'flex-end' },
  closeMark: { fontSize: 30, lineHeight: 32, color: conversationColors.ink },
  declineCopy: { color: conversationColors.ink },
  modal: { flex: 1, backgroundColor: '#21151B72', justifyContent: 'center', padding: 20 },
  dialog: { alignSelf: 'center', width: '100%', maxWidth: 410, borderRadius: 21,
    backgroundColor: conversationColors.canvas, padding: 20, gap: 12, elevation: 8 },
  dialogTitle: { fontSize: 23, color: conversationColors.ink, fontWeight: '800' },
  dialogBody: { fontSize: 16, color: conversationColors.muted, lineHeight: 22 },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  dialogButton: { flex: 1, minWidth: 110, minHeight: 50, borderRadius: 16, padding: 8,
    justifyContent: 'center', alignItems: 'center' },
  outline: { borderWidth: 1, borderColor: conversationColors.border },
  outlineText: { fontSize: 15, fontWeight: '700', color: conversationColors.wine },
  confirm: { flex: 1, minWidth: 132 },
});
