import { Image, Pressable, StyleSheet, Text } from 'react-native';

export function GoogleButton({ title, disabled, onPress }: { title: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
    onPress={onPress} disabled={disabled} style={[styles.button, disabled && styles.disabled]}>
    <Image accessible={false} source={require('../../../assets/google-g.png')} style={styles.logo} />
    <Text style={styles.label}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50, borderRadius: 25, borderWidth: 1, borderColor: '#747775', backgroundColor: '#FFFFFF',
    alignItems: 'center', flexDirection: 'row', gap: 10, paddingHorizontal: 12, paddingVertical: 10,
  },
  disabled: { opacity: 0.6 },
  logo: { width: 18, height: 18, resizeMode: 'contain' },
  label: { color: '#1F1F1F', flex: 1, fontSize: 14, fontWeight: '500', textAlign: 'center', paddingRight: 28 },
});
