import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, Header, Icon, Screen } from '../../shared/MobileUI';

export default function PostMenu({ onChoose, onBack, tabs }: {
  onChoose: (screen: 'foundPost' | 'lostPost') => void; onBack: () => void; tabs: ReactNode;
}) {
  return <Screen>
    <Header title="Đăng bài" onBack={onBack} backLabel="Về bảng tin" />
    <View style={styles.postChoices}>
      {([
        { title: 'Báo mất', description: 'Tôi làm mất đồ', icon: 'search', screen: 'lostPost' },
        { title: 'Báo nhặt', description: 'Tôi nhặt được đồ', icon: 'item', screen: 'foundPost' },
      ] as const).map(choice => <Pressable key={choice.screen} accessibilityRole="button" accessibilityLabel={choice.title}
        onPress={() => onChoose(choice.screen)}
        style={({ pressed }) => [styles.postChoice, pressed && styles.postChoicePressed]}>
        <View style={styles.postChoiceIcon}><Icon name={choice.icon} color={colors.accent} /></View>
        <View style={styles.postChoiceText}>
          <Text style={styles.postChoiceTitle}>{choice.title}</Text>
          <Text style={styles.body}>{choice.description}</Text>
        </View>
        <Icon name="next" color={colors.muted} />
      </Pressable>)}
    </View>
    {tabs}
  </Screen>;
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, flexShrink: 1 },
  postChoices: { flex: 1, padding: 18, gap: 12 },
  postChoice: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: 23, padding: 14, gap: 12 },
  postChoicePressed: { backgroundColor: colors.soft },
  postChoiceIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  postChoiceText: { flex: 1, gap: 2 },
  postChoiceTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
});
