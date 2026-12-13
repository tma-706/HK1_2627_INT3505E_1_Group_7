import { displayablePhoto } from '../media/photo-uri';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../../shared/ui/MobileUI';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { selectPhoto, type PendingPhoto } from '../media/image-upload';
import { changePassword, loadProfile, prepareAvatar, ProfileError, saveProfile, type Profile, type ProfileUpdate } from './profile-api';

import { PasswordInput, styles as identityStyles, timeLeft } from '../identity/IdentityScreen';

const perfBuild = process.env.EXPO_PUBLIC_MOBILE_PERF === '1';

type Screen = 'profile' | 'settings' | 'edit' | 'password';
type Notice = { message: string; field?: string; next?: 'login' | 'leave' };
type DraftImage = { abort: AbortController; photo: PendingPhoto; result: Promise<string | null> };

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
  const [screen, setScreen] = useState<Screen>('profile');
  const [profile, setProfile] = useState<Profile>();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [showSavedProfile, setShowSavedProfile] = useState(false);
  const [needsProfileCheck, setNeedsProfileCheck] = useState(false);
  const [image, setImage] = useState<DraftImage>();
  const [imageState, setImageState] = useState<'working' | 'ready' | 'retry' | 'error'>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [lockedUntil, setLockedUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const mounted = useRef(false);
  const active = useRef<AbortController | null>(null);
  const selected = useRef<DraftImage | null>(null);
  const pickerOpen = useRef(false);
  const initialName = useRef('');
  const nameEdited = useRef(false);

  const run = useCallback(async (callback: (signal: AbortSignal) => Promise<void>, failed: (error: unknown) => void) => {
    if (active.current) return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(true);
    const deadline = setTimeout(() => operation.abort(), 130_000);
    try {
      await callback(operation.signal);
    } catch (error) {
      if (mounted.current && active.current === operation) failed(error);
    } finally {
      clearTimeout(deadline);
      if (active.current === operation) {
        active.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }, []);

  function clearPasswords() {
    setCurrent('');
    setNext('');
  }

  const denied = useCallback((error: unknown) => {
    if (!(error instanceof ProfileError) || ![401, 403].includes(error.status)) return false;
    setCurrent('');
    setNext('');
    selected.current?.abort.abort();
    selected.current = null;
    setImage(undefined);
    setProfile(undefined);
    setNotice(error.status === 401 ? { message: 'Phiên đăng nhập đã hết hiệu lực.', next: 'login' }
      : { message: 'Bạn chưa thể tiếp tục thao tác này.', next: 'leave' });
    return true;
  }, []);

  const reload = useCallback((refreshDraft = false) => {
    void run(async signal => {
      const result = await loadProfile(token, signal);
      if (!mounted.current || signal.aborted) return;
      setProfile(result);
      if (refreshDraft) {
        initialName.current = result.displayName;
        if (!nameEdited.current) setName(result.displayName);
      }
      setShowSavedProfile(refreshDraft);
      if (refreshDraft) setNeedsProfileCheck(false);
      setNotice(undefined);
    }, error => {
      if (!denied(error)) setNotice({ message: 'Chưa tải được hồ sơ. Hãy thử lại.' });
    });
  }, [denied, run, token]);

  useEffect(() => {
    mounted.current = true;
    reload();
    return () => {
      mounted.current = false;
      active.current?.abort();
      active.current = null;
      selected.current?.abort.abort();
      selected.current = null;
    };
  }, [reload]);

  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => setSeconds(Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  async function choose() {
    if (pickerOpen.current || active.current || needsProfileCheck) return;
    pickerOpen.current = true;
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false });
      if (result.canceled || !mounted.current) return;
      const asset = result.assets[0];
      if (!asset) return;
      startAvatar(selectPhoto(asset.uri));
    } catch {
      if (mounted.current) setNotice({ message: 'Không mở được trình chọn ảnh.' });
    } finally {
      pickerOpen.current = false;
    }
  }

  function startAvatar(photo: PendingPhoto) {
    selected.current?.abort.abort();
    const abort = new AbortController();
    const deadline = setTimeout(() => abort.abort(), 130_000);
    const draft: DraftImage = {
      abort, photo, result: prepareAvatar(token, photo, abort.signal).then(id => {
        if (selected.current !== draft || abort.signal.aborted) return null;
        setImageState('ready');
        return id;
      }).catch(error => {
        if (selected.current === draft && !abort.signal.aborted && !denied(error)) {
          const canRetry = error instanceof ProfileError && (error.status === 0 || error.status === 429 || error.status >= 500);
          setImageState(canRetry ? 'retry' : 'error');
          setNotice({ message: error instanceof ProfileError ? error.message : 'Chưa chuẩn bị được ảnh. Hãy chọn ảnh khác.' });
        }
        return null;
      }).finally(() => {
        clearTimeout(deadline);
        if (selected.current === draft && abort.signal.aborted) {
          setImageState('retry');
          setNotice({ message: 'Tải ảnh đại diện quá thời gian. Hãy thử lại.' });
        }
      }),
    };
    selected.current = draft;
    setImage(draft);
    setImageState('working');
    setNotice(undefined);
  }

  function clearImage() {
    selected.current?.abort.abort();
    selected.current = null;
    setImage(undefined);
    setImageState(undefined);
  }

  function discard() {
    clearImage();
    setShowSavedProfile(false);
    setNeedsProfileCheck(false);
    nameEdited.current = false;
    clearPasswords();
    setNotice(undefined);
    setScreen('settings');
  }

  function back() {
    if (active.current || pickerOpen.current) return;
    if (screen === 'profile' || notice?.next === 'leave' || notice?.next === 'login') return onBack();
    if (screen === 'settings') {
      setNotice(undefined);
      setScreen('profile');
      return;
    }
    if (screen === 'password') return discard();
    const dirty = nameEdited.current || image;
    if (!dirty) return discard();
    Alert.alert('Bỏ thay đổi?', 'Các chỉnh sửa đang nhập sẽ mất.', [
      { text: 'Tiếp tục chỉnh sửa', style: 'cancel' }, { text: 'Bỏ thay đổi', style: 'destructive', onPress: discard },
    ], { cancelable: true });
  }

  function save() {
    if (!profile || active.current || pickerOpen.current || needsProfileCheck) return;
    setNotice(undefined);
    const patch: ProfileUpdate = {};
    if (nameEdited.current && name !== profile.displayName) patch.displayName = name;
    if (patch.displayName !== undefined && (!name.trim() || [...name].length > 50)) {
      return setNotice({ field: 'displayName', message: 'Nhập tên hiển thị, tối đa 50 ký tự.' });
    }
    const draft = selected.current;
    void run(async signal => {
      if (draft) {
        const id = await draft.result;
        if (!id || draft !== selected.current || signal.aborted) return;
        patch.avatarUploadId = id;
      }
      if (!Object.keys(patch).length) return discard();
      const result = await saveProfile(token, patch, signal);
      if (!mounted.current || signal.aborted) return;
      setProfile(result);
      discard();
      setScreen('profile');
      setNotice({ message: 'Đã cập nhật hồ sơ' });
    }, error => {
      if (denied(error)) return;
      if (error instanceof ProfileError && error.status < 500) {
        if ([404, 409].includes(error.status)) setImageState('error');
        setNotice({ field: error.field, message: [404, 409].includes(error.status) ? 'Ảnh không còn sẵn sàng. Hãy chọn ảnh khác.' : error.message });
      } else {
        setShowSavedProfile(false);
        setNeedsProfileCheck(true);
        setNotice({ message: 'Chưa xác nhận kết quả lưu. Kiểm tra hồ sơ trước khi gửi lại.' });
      }
    });
  }

  function submitPassword() {
    if (active.current || seconds > 0) return;
    if (!current) return setNotice({ field: 'currentPassword', message: 'Nhập mật khẩu hiện tại.' });
    if ([...next].length < 15 || [...next].length > 128) {
      return setNotice({ field: 'newPassword', message: 'Nhập mật khẩu mới từ 15 đến 128 ký tự.' });
    }
    setNotice(undefined);
    void run(async signal => {
      await changePassword(token, { currentPassword: current, newPassword: next }, signal);
      if (!mounted.current || signal.aborted) return;
      discard();
      setLockedUntil(0);
      setNotice({ message: 'Đã đổi mật khẩu.' });
    }, error => {
      if (error instanceof ProfileError && error.status === 401) return onLogin();
      if (denied(error)) return;
      if (error instanceof ProfileError && error.status === 429) {
        const remaining = Math.max(1, Math.min(900, error.retryAfter ?? 900));
        setLockedUntil(Date.now() + remaining * 1000);
        setSeconds(remaining);
        clearPasswords();
      } else if (error instanceof ProfileError && error.status < 500) {
        setNotice({ field: error.field, message: error.message });
      } else {
        setNotice({ message: 'Chưa xác nhận được kết quả. Bạn có thể thử lại.' });
      }
    });
  }

  const field = (label: string, value: string, key: string, update: (text: string) => void) => <>
    <Text style={style.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={update} style={style.input} editable={!busy} />
    {notice?.field === key && <Text accessibilityRole="alert" style={style.error}>{notice.message}</Text>}
  </>;
  const terminal = !profile || notice?.next === 'leave' || notice?.next === 'login';
  const showPosts = !terminal && screen === 'profile';
  const goBack = notice?.next === 'login' && profile ? discard : back;
  useEffect(() => {
    if (showPosts) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  });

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
        <SettingsRow label="Chỉnh sửa hồ sơ" disabled={logoutPending} onPress={() => {
          initialName.current = profile.displayName;
          nameEdited.current = false;
          setName(profile.displayName);
          setNotice(undefined);
          setScreen('edit');
        }} />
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
        {field('Tên hiển thị', name, 'displayName', value => {
          nameEdited.current = value !== initialName.current;
          setName(value);
        })}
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
