import type { ComponentProps } from 'react';
import { Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = {
  canvas: '#FBF8F7',
  surface: '#FFFFFF',
  ink: '#291E2C',
  muted: '#695C68',
  border: '#E9DFE5',
  soft: '#F4EBEF',
  accent: '#92294C',
  dark: '#392239',
  paper: '#FFF5F7',
  error: '#A33245',
};

export function Screen({ style, showStatusBar = true, ...props }: ComponentProps<typeof SafeAreaView> & { showStatusBar?: boolean }) {
  return <SafeAreaView {...props} style={[styles.screen, style]}>
    {showStatusBar && <StatusBar barStyle="dark-content" />}
    {props.children}
  </SafeAreaView>;
}

const images = {
  feed: require('../../assets/feed/feed.png'),
  post: require('../../assets/feed/post.png'),
  notifications: require('../../assets/feed/bell.png'),
  profile: require('../../assets/feed/profile.png'),
};

export function Icon({ name, color = colors.ink, size = 22 }: {
  name: keyof typeof images | 'back' | 'next' | 'search' | 'item' | 'settings' | 'chat' | 'send' | 'check' | 'clock';
  color?: string;
  size?: number;
}) {
  if (name === 'send') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.sendArrow, { borderLeftColor: color }]} />
  </View>;
  if (name === 'check') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.check, { borderColor: color }]} />
  </View>;
  if (name === 'clock') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.clock, { borderColor: color }]}>
      <View style={[styles.clockHands, { borderColor: color }]} />
    </View>
  </View>;
  if (name === 'chat') return <View accessible={false} style={{ width: size, height: size }}>
    <View style={{ position: 'absolute', right: 0, bottom: 3, width: '70%', height: '56%',
      borderWidth: 2, borderColor: color, borderRadius: 5 }} />
    <View style={{ position: 'absolute', left: 0, top: 2, width: '75%', height: '60%',
      backgroundColor: colors.surface, borderWidth: 2, borderColor: color, borderRadius: 5 }} />
  </View>;
  if (name === 'back' || name === 'next') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.arrow, { borderColor: color, transform: [{ rotate: name === 'back' ? '-135deg' : '45deg' }] }]} />
  </View>;
  if (name === 'search') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.searchLens, { borderColor: color }]} />
    <View style={[styles.searchHandle, { backgroundColor: color }]} />
  </View>;
  if (name === 'item') return <View accessible={false} style={[styles.icon, { width: size, height: size }]}>
    <View style={[styles.itemLid, { borderColor: color }]} />
    <View style={[styles.itemBox, { borderColor: color }]}>
      <View style={[styles.itemLine, { backgroundColor: color }]} />
    </View>
  </View>;
  if (name === 'settings') return <Text accessible={false}
    style={{ color, fontSize: size, includeFontPadding: false }}>{'⚙︎'}</Text>;
  return <Image accessible={false} source={images[name]} style={{ width: size, height: size, tintColor: color }} />;
}

export function Header({ title, onBack, backLabel = 'Quay lại', disabled, onSettings, action, leading, bordered }: {
  title: string; onBack: () => void; backLabel?: string; disabled?: boolean; onSettings?: () => void;
  action?: ComponentProps<typeof View>['children']; leading?: ComponentProps<typeof View>['children']; bordered?: boolean;
}) {
  return <View style={[styles.header, bordered && styles.borderedHeader]}>
    <Pressable accessibilityRole="button" accessibilityLabel={backLabel} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onBack}
      style={({ pressed }) => [styles.back, pressed && styles.pressed, disabled && styles.disabled]}>
      <Icon name="back" />
    </Pressable>
    {leading}
    <Text accessibilityRole="header" style={[styles.headerTitle, bordered && styles.borderedHeaderTitle]}>{title}</Text>
    {action}
    {onSettings && <Pressable accessibilityRole="button" accessibilityLabel="Cài đặt"
      onPress={onSettings} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
      <Icon name="settings" size={25} />
    </Pressable>}
  </View>;
}

export function Button({ title, onPress, disabled, testID, accessibilityLabel, tone = 'secondary', compact }: {
  title: string; onPress: () => void; disabled?: boolean; testID?: string; accessibilityLabel?: string;
  tone?: 'primary' | 'secondary' | 'plain'; compact?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} testID={testID} accessibilityLabel={accessibilityLabel}
    style={({ pressed }) => [styles.button, compact && styles.compactButton, styles[tone],
      pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={[styles.buttonTitle, compact && styles.compactButtonTitle, tone === 'primary' && styles.primaryTitle]}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 8, gap: 12 },
  borderedHeader: { backgroundColor: colors.surface, paddingLeft: 12, paddingRight: 16, gap: 9,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  borderedHeaderTitle: { fontSize: 18 },
  headerTitle: { flex: 1, color: colors.ink, fontSize: 20, fontWeight: '800', letterSpacing: -0.35 },
  back: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  button: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 11 },
  compactButton: { minHeight: 48, minWidth: 48, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4 },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.soft },
  plain: { backgroundColor: 'transparent' },
  buttonTitle: { color: colors.accent, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  compactButtonTitle: { fontSize: 13 },
  primaryTitle: { color: colors.surface },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
  icon: { justifyContent: 'center', alignItems: 'center' },
  arrow: { width: 8, height: 8, borderRightWidth: 2, borderTopWidth: 2 },
  sendArrow: { width: 0, height: 0, borderTopWidth: 8, borderBottomWidth: 8, borderLeftWidth: 19,
    borderTopColor: 'transparent', borderBottomColor: 'transparent' },
  check: { width: 17, height: 9, borderBottomWidth: 2.5, borderLeftWidth: 2.5, transform: [{ rotate: '-45deg' }] },
  clock: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  clockHands: { width: 4, height: 5, borderLeftWidth: 1.5, borderBottomWidth: 1.5, marginLeft: 3, marginBottom: 4 },
  searchLens: { width: 13, height: 13, borderRadius: 7, borderWidth: 2, marginRight: 4, marginBottom: 4 },
  searchHandle: { width: 7, height: 2, borderRadius: 1, position: 'absolute', right: 1, bottom: 4, transform: [{ rotate: '45deg' }] },
  itemLid: { width: 19, height: 5, borderWidth: 1.6, borderRadius: 2 },
  itemBox: { width: 16, height: 11, borderWidth: 1.6, borderTopWidth: 0, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, alignItems: 'center' },
  itemLine: { width: 5, height: 1.5, marginTop: 3, borderRadius: 1 },
});
