import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, Icon } from './MobileUI';

const tabs = [
  { id: 'feed', label: 'Bảng tin', icon: 'feed' },
  { id: 'postMenu', label: 'Đăng bài', icon: 'post' },
  { id: 'inbox', label: 'Tin nhắn', icon: 'chat' },
  { id: 'profile', label: 'Hồ sơ', icon: 'profile' },
] as const;

export type MainTab = typeof tabs[number]['id'];

export default function MainTabs({ selected, onSelect, pending }: {
  selected: MainTab; onSelect: (tab: MainTab) => void; pending: boolean;
}) {
  return <View style={styles.tabs} accessibilityRole="tablist">
    {tabs.map(({ id, label, icon }) => <Tab key={id} label={label} icon={icon}
      selected={selected === id} onPress={() => onSelect(id)} disabled={pending && id !== 'feed'} />)}
  </View>;
}

function Tab({ label, icon, selected, onPress, disabled }: {
  label: string; icon: 'feed' | 'post' | 'profile' | 'chat';
  selected?: boolean; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
    disabled={disabled} onPress={onPress} style={styles.tab}>
    <View style={[styles.tabIcon, selected && styles.selectedTab]}>
      <Icon name={icon} color={selected ? colors.accent : colors.muted} size={21} />
    </View>
    <Text style={[styles.tabLabel, selected && styles.selectedLabel]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1,
    borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 6 },
  tab: { flex: 1, minHeight: 50, gap: 3, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 2 },
  tabIcon: { width: 47, height: 31, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  selectedTab: { backgroundColor: colors.soft },
  tabLabel: { color: colors.muted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  selectedLabel: { color: colors.accent, fontWeight: '800' },
});
