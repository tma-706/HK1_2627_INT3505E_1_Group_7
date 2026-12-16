import type { ComponentProps } from 'react';
import { Image, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export const colors = {
  canvas: '#F2EFE8',
  surface: '#FAF7EF',
  ink: '#292D26',
  muted: '#545B50',
  border: '#D8D8CA',
  outline: '#808572',
  soft: '#DAE1D1',
  accent: '#485D49',
  dark: '#344535',
  paper: '#FAF7EF',
  error: '#8A4844',
  scrim: '#292D2672',
};

export function Screen({ style, showStatusBar = true, ...props }: ComponentProps<typeof SafeAreaView> & { showStatusBar?: boolean }) {
  return <SafeAreaView {...props} style={[styles.screen, style]}>
    {showStatusBar && <StatusBar barStyle="dark-content" />}
    {props.children}
  </SafeAreaView>;
}

// Material Symbols Rounded from Google, licensed under Apache 2.0.
const icons = {
  feed: require('../../../assets/material-symbols-rounded/newspaper.png'),
  post: require('../../../assets/material-symbols-rounded/add_box.png'),
  notifications: require('../../../assets/material-symbols-rounded/notifications.png'),
  profile: require('../../../assets/material-symbols-rounded/person.png'),
  back: require('../../../assets/material-symbols-rounded/arrow_back.png'),
  next: require('../../../assets/material-symbols-rounded/chevron_right.png'),
  search: require('../../../assets/material-symbols-rounded/search.png'),
  item: require('../../../assets/material-symbols-rounded/inventory_2.png'),
  settings: require('../../../assets/material-symbols-rounded/settings.png'),
  chat: require('../../../assets/material-symbols-rounded/chat_bubble.png'),
  send: require('../../../assets/material-symbols-rounded/send.png'),
  filter: require('../../../assets/material-symbols-rounded/tune.png'),
  handover: require('../../../assets/material-symbols-rounded/inbox.png'),
  showPassword: require('../../../assets/material-symbols-rounded/visibility.png'),
  hidePassword: require('../../../assets/material-symbols-rounded/visibility_off.png'),
  success: require('../../../assets/material-symbols-rounded/check_circle.png'),
  zoomIn: require('../../../assets/material-symbols-rounded/add.png'),
  zoomOut: require('../../../assets/material-symbols-rounded/remove.png'),
  resetMap: require('../../../assets/material-symbols-rounded/home.png'),
  close: require('../../../assets/material-symbols-rounded/close.png'),
};

export function Icon({ name, color = colors.ink, size = 24 }: {
  name: keyof typeof icons; color?: string; size?: number;
}) {
  return <Image accessible={false} source={icons[name]} style={{ width: size, height: size, tintColor: color }} />;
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
    <Text accessibilityRole="header" style={[styles.headerTitle, bordered && styles.borderedHeaderTitle]}
      numberOfLines={bordered ? 1 : undefined}>{title}</Text>
    {action}
    {onSettings && <Pressable accessibilityRole="button" accessibilityLabel="Cài đặt"
      onPress={onSettings} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
      <Icon name="settings" />
    </Pressable>}
  </View>;
}

export function Button({ title, onPress, disabled, testID, accessibilityLabel, tone = 'secondary', compact }: {
  title: string; onPress: () => void; disabled?: boolean; testID?: string; accessibilityLabel?: string;
  tone?: 'primary' | 'secondary' | 'plain' | 'danger'; compact?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} testID={testID} accessibilityLabel={accessibilityLabel}
    style={({ pressed }) => [styles.button, styles[tone], compact && styles.compactButton, pressed && styles.pressed, disabled && styles.disabled]}>
    <Text style={[styles.buttonTitle, compact && styles.compactButtonTitle, (tone === 'primary' || tone === 'danger') && styles.primaryTitle]}>{title}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 8, gap: 12 },
  borderedHeader: { backgroundColor: colors.surface, paddingLeft: 12, paddingRight: 16, gap: 9,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  borderedHeaderTitle: { fontSize: 18 },
  headerTitle: { flex: 1, color: colors.ink, fontSize: 20, fontWeight: '700', letterSpacing: -0.35 },
  back: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  button: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 11 },
  compactButton: { minHeight: 48, minWidth: 48, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4 },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.soft },
  danger: { backgroundColor: colors.error },
  plain: { backgroundColor: 'transparent' },
  buttonTitle: { color: colors.accent, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  compactButtonTitle: { fontSize: 13 },
  primaryTitle: { color: colors.surface },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
});
