import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Icon } from '../../shared/ui/MobileUI';
import type { MatchSuggestions } from './matching-api';
import { useMatchSuggestions } from './use-match-suggestions';
import type { SuggestionRemoval } from './use-suggestion-removals';

const evidence = { weak: 'thấp', moderate: 'vừa', strong: 'cao' } as const;
type Suggestion = MatchSuggestions['items'][number];

export default function MatchSuggestionsPanel({ token, postId, onOpen, onLogin, removals = [], onDismissed, onRestored, onCloseNotice }: {
  token: string; postId: string; onOpen: (id: string) => void; onLogin: () => void;
  removals?: SuggestionRemoval[];
  onDismissed: (removal: SuggestionRemoval) => void;
  onRestored: (foundPostId: string) => void;
  onCloseNotice: (foundPostId: string) => void;
}) {
  const { result, suggestions, pending, error, clearError, retry, changeDismissal } =
    useMatchSuggestions(token, postId, onLogin, onDismissed, onRestored);
  const removedId = removals.find(item => item.lostPostId === postId)?.foundPostId;
  const items = suggestions?.items.filter(item => !removals.some(removal => removal.foundPostId === item.postId)) ?? [];

  function confirmDismissal(foundPostId: string) {
    Alert.alert('Đây không phải đồ của bạn?',
      'Bài nhặt này sẽ không còn xuất hiện trong gợi ý và Bản tin của bạn.', [
        { text: 'Giữ lại', style: 'cancel' },
        { text: 'Xoá gợi ý', style: 'destructive', onPress: () => { void changeDismissal(foundPostId, true); } },
      ], { cancelable: true });
  }

  return <View style={styles.panel}>
    <Text accessibilityRole="header" style={styles.title}>Bài nhặt gợi ý</Text>
    {!result && <ActivityIndicator accessibilityLabel="Đang tải gợi ý" color={colors.accent} />}
    {result && 'status' in result && result.status === 401 && <Button title="Đăng nhập để xem gợi ý" onPress={onLogin} />}
    {result && !suggestions && (!('status' in result) || result.status !== 401) && <>
      <Text>Chưa tải được gợi ý.</Text>
      <Button title="Thử lại" onPress={retry} />
    </>}
    {suggestions?.state === 'disabled' && <Text>Gợi ý chưa khả dụng cho loại đồ này.</Text>}
    {suggestions?.state === 'processing' && <Text>Đang đối sánh giấy tờ.</Text>}
    {suggestions?.state === 'failed' && <Text>Chưa xử lý được đối sánh giấy tờ.</Text>}
    {suggestions?.state === 'insufficientData' && <Text>Chưa đủ thông tin giấy tờ để đối sánh.</Text>}
    {suggestions?.state === 'ready' && (items.length === 0
      ? <View style={styles.empty}>
        <Icon name="search" color={colors.accent} size={20} />
        <Text style={styles.emptyText}>Chưa tìm thấy bài nhặt phù hợp.</Text>
      </View>
      : <View style={styles.list}>{items.map((item, index) =>
        <SuggestionRow key={item.postId} item={item} separator={index > 0} pending={pending}
          onOpen={() => onOpen(item.postId)} onRemove={() => confirmDismissal(item.postId)} />)}</View>)}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {removedId && <View style={styles.snackbar}>
      <Text accessibilityLiveRegion="polite" style={styles.snackbarMessage}>Đã xoá gợi ý</Text>
      <Pressable accessibilityRole="button" disabled={pending}
        onPress={() => { void changeDismissal(removedId, false); }} style={styles.undoTarget}>
        <Text style={styles.undo}>Hoàn tác</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" disabled={pending}
        onPress={() => { clearError(); onCloseNotice(removedId); }} style={styles.target}>
        <Text allowFontScaling={false} style={styles.close}>×</Text>
      </Pressable>
    </View>}
  </View>;
}

function SuggestionRow({ item, separator, pending, onOpen, onRemove }: {
  item: Suggestion;
  separator: boolean;
  pending: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return <View style={[styles.row, separator && styles.separator]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Xem bài nhặt: ${item.title}`}
      onPress={() => onOpen()} style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
      <Icon name="item" color={colors.accent} size={20} />
      <View style={styles.itemCopy}>
        <Text style={styles.itemTitle}>{item.title}</Text>
        {'evidenceLevel' in item && <Text style={styles.evidence}>Mức bằng chứng {evidence[item.evidenceLevel]}</Text>}
      </View>
      <Icon name="next" color={colors.accent} size={16} />
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`Xoá gợi ý: ${item.title}`} disabled={pending}
      onPress={() => onRemove()} style={({ pressed }) => [styles.target, styles.rowAction, pressed && styles.pressed]}>
      <Text allowFontScaling={false} style={styles.remove}>×</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 10, paddingBottom: 6 },
  title: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  list: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 4 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  open: { flex: 1, minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  itemCopy: { flex: 1 },
  itemTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  evidence: { color: colors.muted, fontSize: 13 },
  target: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  rowAction: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  remove: { width: 30, height: 30, lineHeight: 29, textAlign: 'center', borderRadius: 15, overflow: 'hidden',
    backgroundColor: colors.soft, color: colors.accent, fontSize: 23, includeFontPadding: false },
  pressed: { opacity: 0.6 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, padding: 14,
    borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  emptyText: { flex: 1, color: colors.muted },
  snackbar: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.ink, borderRadius: 12, paddingLeft: 12 },
  snackbarMessage: { flex: 1, color: colors.paper, fontWeight: '700', paddingVertical: 8 },
  undoTarget: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
  undo: { color: '#FFC1D7', fontWeight: '700' },
  close: { color: colors.paper, fontSize: 24 },
  error: { color: colors.error },
});
