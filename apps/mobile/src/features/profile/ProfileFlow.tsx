import { displayablePhoto } from '../media/photo-uri';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../../shared/ui/MobileUI';
import { useProfile } from './use-profile';
import { PasswordInput, styles as identityStyles, timeLeft } from '../identity/IdentityScreen';

const perfBuild = process.env.EXPO_PUBLIC_MOBILE_PERF === '1';

function Action({ label, onPress, disabled = false, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Button title={label} onPress={onPress} disabled={disabled} tone={secondary ? 'secondary' : 'primary'} />;
}

export function AuthorAvatar({ uri, name, small = false }: { uri?: string | null; name: string; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => { setFailed(false); }, [uri]);
  const frame = [style.avatar, small && style.smallAvatar];
  return displayablePhoto(uri) && !failed
    ? <Image accessibilityLabel="Ảnh đại diện" source={{ uri }} style={frame} onError={() => setFailed(true)}
        onLoad={perfBuild ? () => setLoaded(uri) : undefined}
        testID={perfBuild && loaded === uri ? 'mobile-perf-avatar-ready' : undefined} />
    : <View style={frame}><Text style={style.initial}>{name.trim().slice(0, 1).toUpperCase()}</Text></View>;
}

export default function ProfileFlow({ token, onBack, onLogin, renderPosts, onLogout, logoutPending, logoutMessage }: {
  token: string; onBack: () => void; onLogin: () => void; renderPosts: (identity: ReactNode) => ReactNode; onLogout: () => void; logoutPending: boolean; logoutMessage?: string;
}) {
  const {
    profile, screen, setScreen, busy, notice, setNotice, reload, goBack,
    editProfile, name, editName, showSavedProfile, needsProfileCheck, choose, image, imageState,
    startAvatar, clearImage, save, current, next, setCurrent, setNext, seconds, submitPassword,
  } = useProfile(token, onBack, onLogin);

  const field = (label: string, value: string, key: string, update: (text: string) => void) => <>
    <Text style={style.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={update} style={style.input} editable={!busy} />
    {notice?.field === key && <Text accessibilityRole="alert" style={style.error}>{notice.message}</Text>}
  </>;
  const terminal = !profile || notice?.next === 'leave' || notice?.next === 'login';
  const showPosts = !terminal && screen === 'profile';
  if (showPosts) return renderPosts(
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${profile.displayName}, ${profile.email}`}
        accessibilityHint="Mở Cài đặt"
        onPress={() => { setNotice(undefined); setScreen('settings'); }}
        style={({ pressed }) => [style.identity, pressed && style.identityPressed]}>
        <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} />
        <View style={style.identityText}>
          <Text style={style.heading}>{profile.displayName}</Text>
          <Text style={style.identityEmail}>{profile.email}</Text>
        </View>
        <Icon name="next" color={colors.paper} />
      </Pressable>
      {notice && <Text accessibilityRole="alert" style={[style.notice, style.profileNotice]}>{notice.message}</Text>}
    </>,
  );

  const heading = screen === 'edit' ? 'Chỉnh sửa hồ sơ' : screen === 'password' ? 'Đổi mật khẩu'
    : screen === 'settings' ? 'Cài đặt' : 'Hồ sơ';
  return <MobileScreen>
    <Header title={heading} onBack={goBack} disabled={busy} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={style.content}>
      {busy && <ActivityIndicator accessibilityLabel="Đang xử lý" color={colors.accent} />}
      {notice && !notice.field && <Text accessibilityRole="alert"
        style={notice.message === 'Đã đổi mật khẩu.' ? identityStyles.success : style.notice}>{notice.message}</Text>}
      {notice?.next === 'login' && <Action label={profile ? 'Đăng nhập lại để kiểm tra' : 'Đăng nhập'}
        onPress={onLogin} />}
      {!profile && !busy && !notice?.next && <Action label="Thử tải lại" onPress={() => reload()} />}
      {!terminal && screen === 'settings' && <>
        {logoutMessage && <Text accessibilityRole="alert" style={style.notice}>{logoutMessage}</Text>}
        <SettingsRow label="Chỉnh sửa hồ sơ" disabled={logoutPending} onPress={editProfile} />
        {profile.hasPassword !== false
          && <SettingsRow label="Đổi mật khẩu" disabled={logoutPending} onPress={() => { setNotice(undefined); setScreen('password'); }} />}
        <View style={style.logout}>
          <Button title={logoutPending ? 'Đang đăng xuất…' : 'Đăng xuất'} tone="danger"
            onPress={onLogout} disabled={logoutPending || busy} />
        </View>
      </>}
      {!terminal && screen === 'edit' && <>
        {showSavedProfile && <View style={style.notice}>
          <Text style={style.label}>Hồ sơ đang lưu trên máy chủ</Text>
          <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} small />
          <Text style={style.body}>{profile.displayName}</Text>
        </View>}
        {image ? <Image accessibilityLabel="Ảnh đã chọn" source={{ uri: image.photo.uri }} style={style.avatar} />
          : <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} />}
        <Action label="Chọn ảnh" secondary disabled={busy || needsProfileCheck} onPress={() => { void choose(); }} />
        {image && imageState === 'retry' && <Action label="Thử tải ảnh lại" secondary
          disabled={busy || needsProfileCheck} onPress={() => startAvatar(image.photo)} />}
        {image && <Button title="Bỏ ảnh đã chọn" tone="plain" disabled={busy || needsProfileCheck} onPress={() => {
          clearImage();
          setNotice(undefined);
        }} />}
        <Text style={style.body}>{imageState === 'working' ? 'Đang chuẩn bị ảnh…'
          : imageState === 'ready' ? 'Ảnh đã sẵn sàng' : 'JPEG, PNG, WebP · tối đa 10 MB'}</Text>
        {field('Tên hiển thị', name, 'displayName', editName)}
        <Text style={style.label}>Email · Chỉ đọc</Text><Text style={style.body}>{profile.email}</Text>
        {needsProfileCheck ? <Action label="Kiểm tra hồ sơ" disabled={busy} onPress={() => reload(true)} />
          : <Action label={busy ? 'Đang lưu…' : 'Lưu'} disabled={busy || imageState === 'error' || imageState === 'retry'} onPress={save} />}
      </>}
      {!terminal && screen === 'password' && <>
        <PasswordInput label="Mật khẩu hiện tại" current value={current}
          onChange={value => { setCurrent(value); setNotice(undefined); }}
          disabled={busy || seconds > 0}
          error={seconds > 0 ? 'Thử lại sau ' + timeLeft(seconds) + '.' : notice?.field === 'currentPassword' ? notice.message : undefined} />
        <PasswordInput label="Mật khẩu mới" value={next}
          onChange={value => { setNext(value); setNotice(undefined); }}
          disabled={busy || seconds > 0} hint="Từ 15 đến 128 ký tự."
          error={notice?.field === 'newPassword' ? notice.message : undefined} />
        <Action label={busy ? 'Đang đổi mật khẩu…' : 'Đổi mật khẩu'} disabled={busy || seconds > 0} onPress={submitPassword} />
      </>}
    </ScrollView>
  </MobileScreen>;
}

function SettingsRow({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    onPress={onPress} disabled={disabled} style={style.settingsRow}>
    <Text style={style.label}>{label}</Text>
    <Icon name="next" color={colors.muted} />
  </Pressable>;
}

const style = StyleSheet.create({
  settingsRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 1, borderBottomColor: colors.border },
  logout: { alignSelf: 'center', width: '60%', maxWidth: 220, marginTop: 12 },
  content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28, gap: 12 },
  identity: { backgroundColor: colors.dark, padding: 16, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 14, margin: 16, marginTop: 6 },
  identityPressed: { opacity: 0.85 },
  identityText: { flex: 1, gap: 4 },
  heading: { color: colors.surface, fontSize: 23, fontWeight: '800' },
  identityEmail: { color: colors.paper, fontSize: 14 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, color: colors.muted },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  smallAvatar: { width: 36, height: 36, borderRadius: 18 },
  initial: { color: colors.accent, fontWeight: '800', fontSize: 17 },
  profileNotice: { marginHorizontal: 16, marginBottom: 8 },
  notice: { color: colors.ink, backgroundColor: colors.soft, borderRadius: 15, padding: 12 },
  error: { color: colors.error, fontSize: 14 },
  input: { minHeight: 48, borderRadius: 15, borderWidth: 1, backgroundColor: colors.surface, borderColor: colors.border,
    paddingHorizontal: 14, color: colors.ink },
});
