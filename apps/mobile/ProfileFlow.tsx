import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { changePassword, loadProfile, prepareAvatar, ProfileError, saveProfile, type Profile, type ProfileUpdate } from './profile-api';

const perfBuild = process.env.EXPO_PUBLIC_MOBILE_PERF === '1';

type Screen = 'profile' | 'edit' | 'password';
type Notice = { message: string; field?: string; next?: 'login' | 'leave' };
type DraftImage = { abort: AbortController; uri: string; result: Promise<string | null> };

function Action({ label, onPress, disabled = false, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={[style.button, secondary && style.secondary, disabled && style.disabled]}>
    <Text style={[style.buttonLabel, (secondary || disabled) && style.secondaryLabel]}>{label}</Text>
  </Pressable>;
}

export function AuthorAvatar({ uri, name, small = false }: { uri?: string | null; name: string; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => { setFailed(false); }, [uri]);
  const frame = [style.avatar, small && style.smallAvatar];
  return uri?.startsWith('https://') && !failed
    ? <Image accessibilityLabel="Ảnh đại diện" source={{ uri }} style={frame} onError={() => setFailed(true)}
        onLoad={perfBuild ? () => setLoaded(uri) : undefined}
        testID={perfBuild && loaded === uri ? 'mobile-perf-avatar-ready' : undefined} />
    : <View style={frame}><Text style={style.initial}>{name.trim().slice(0, 1).toUpperCase()}</Text></View>;
}

export default function ProfileFlow({ token, onBack, onLogin, onVerifyPassword, onMyPosts }: {
  token: string; onBack: () => void; onLogin: () => void; onVerifyPassword: () => void; onMyPosts: () => void;
}) {
  const [screen, setScreen] = useState<Screen>('profile');
  const [profile, setProfile] = useState<Profile>();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [showSavedProfile, setShowSavedProfile] = useState(false);
  const [needsProfileCheck, setNeedsProfileCheck] = useState(false);
  const [image, setImage] = useState<DraftImage>();
  const [imageState, setImageState] = useState<'working' | 'ready' | 'error'>();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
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
    setConfirmation('');
  }

  const denied = useCallback((error: unknown) => {
    if (!(error instanceof ProfileError) || ![401, 403].includes(error.status)) return false;
    setCurrent('');
    setNext('');
    setConfirmation('');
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
      selected.current?.abort.abort();
      const abort = new AbortController();
      const draft: DraftImage = {
        abort, uri: asset.uri, result: prepareAvatar(token, asset.uri, abort.signal).then(id => {
          if (selected.current !== draft || abort.signal.aborted) return null;
          setImageState('ready');
          return id;
        }).catch(error => {
          if (selected.current === draft && !abort.signal.aborted) {
            setImageState('error');
            if (!denied(error)) setNotice({ message: error instanceof ProfileError ? error.message : 'Chưa chuẩn bị được ảnh. Hãy chọn ảnh khác.' });
          }
          return null;
        }),
      };
      selected.current = draft;
      setImage(draft);
      setImageState('working');
      setNotice(undefined);
    } catch {
      if (mounted.current) setNotice({ message: 'Không mở được trình chọn ảnh.' });
    } finally {
      pickerOpen.current = false;
    }
  }

  function discard() {
    selected.current?.abort.abort();
    selected.current = null;
    setImage(undefined);
    setImageState(undefined);
    setShowSavedProfile(false);
    setNeedsProfileCheck(false);
    nameEdited.current = false;
    clearPasswords();
    setNotice(undefined);
    setScreen('profile');
  }

  function back() {
    if (active.current || pickerOpen.current) return;
    if (screen === 'profile' || notice?.next === 'leave' || notice?.next === 'login') return onBack();
    const dirty = screen === 'edit' ? nameEdited.current || image : current || next || confirmation;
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
    if (patch.displayName !== undefined && (!name.trim() || [...name].length < 2 || [...name].length > 50)) {
      return setNotice({ field: 'displayName', message: 'Nhập tên hiển thị từ 2 đến 50 ký tự.' });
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
    if (next !== confirmation) return setNotice({ field: 'confirmation', message: 'Hai lần nhập mật khẩu mới chưa khớp.' });
    setNotice(undefined);
    void run(async signal => {
      await changePassword(token, { currentPassword: current, newPassword: next }, signal);
      if (!mounted.current || signal.aborted) return;
      discard();
      setLockedUntil(0);
      setNotice({ message: 'Đã đổi mật khẩu. Các phiên trên thiết bị khác đã kết thúc.' });
    }, error => {
      if (denied(error)) return;
      if (error instanceof ProfileError && error.status === 429) {
        const remaining = Math.max(1, Math.min(900, error.retryAfter ?? 900));
        setLockedUntil(Date.now() + remaining * 1000);
        setSeconds(remaining);
        clearPasswords();
      } else if (error instanceof ProfileError && error.status < 500) {
        setNotice({ field: error.field, message: error.message });
      } else {
        clearPasswords();
        setNotice({ message: 'Chưa xác nhận đã đổi mật khẩu. Bạn có thể đăng nhập lại để kiểm tra mật khẩu mới.', next: 'login' });
      }
    });
  }

  const field = (label: string, value: string, key: string, update: (text: string) => void, password = false) => <>
    <Text style={style.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={update} style={style.input}
      editable={!busy && (!password || !seconds)} secureTextEntry={password}
      autoCapitalize={password ? 'none' : 'sentences'} autoCorrect={!password}
      autoComplete={key === 'currentPassword' ? 'current-password' : password ? 'new-password' : 'off'} />
    {notice?.field === key && <Text accessibilityRole="alert" style={style.error}>{notice.message}</Text>}
  </>;
  const terminal = !profile || notice?.next === 'leave' || notice?.next === 'login';
  const heading = screen === 'edit' ? 'Chỉnh sửa hồ sơ' : screen === 'password' ? 'Đổi mật khẩu' : 'Hồ sơ';
  return <SafeAreaView style={style.screen}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={style.content}>
      <Text accessibilityRole="header" style={style.heading}>{heading}</Text>
      {busy && <ActivityIndicator accessibilityLabel="Đang xử lý" color="#1E4BDD" />}
      {notice && !notice.field && <Text accessibilityRole="alert" style={style.notice}>{notice.message}</Text>}
      {notice?.next === 'login' && <Action label={profile ? 'Đăng nhập lại để kiểm tra' : 'Đăng nhập'}
        onPress={profile ? onVerifyPassword : onLogin} />}
      {notice?.next === 'leave' && <Action label="Về bảng tin" onPress={onBack} />}
      {!profile && !busy && !notice?.next && <Action label="Thử tải lại" onPress={() => reload()} />}
      {!terminal && screen === 'profile' && <>
        <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} />
        <Text style={style.heading}>{profile.displayName}</Text><Text style={style.body}>{profile.email}</Text>
        <Action label="Bài viết của tôi" onPress={onMyPosts} />
        <Action label="Chỉnh sửa hồ sơ" onPress={() => {
          initialName.current = profile.displayName;
          nameEdited.current = false;
          setName(profile.displayName);
          setNotice(undefined);
          setScreen('edit');
        }} />
        <Action label="Đổi mật khẩu" secondary onPress={() => { setNotice(undefined); setScreen('password'); }} />
      </>}
      {!terminal && screen === 'edit' && <>
        {showSavedProfile && <View style={style.notice}>
          <Text style={style.label}>Hồ sơ đang lưu trên máy chủ</Text>
          <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} small />
          <Text style={style.body}>{profile.displayName}</Text>
        </View>}
        {image ? <Image accessibilityLabel="Ảnh đã chọn" source={{ uri: image.uri }} style={style.avatar} />
          : <AuthorAvatar uri={profile.avatarUrl} name={profile.displayName} />}
        <Action label="Chọn ảnh" secondary disabled={busy || needsProfileCheck} onPress={() => { void choose(); }} />
        <Text style={style.body}>{imageState === 'working' ? 'Đang chuẩn bị ảnh…'
          : imageState === 'ready' ? 'Ảnh đã sẵn sàng' : 'JPEG, PNG, WebP · tối đa 10 MB'}</Text>
        {field('Tên hiển thị', name, 'displayName', value => {
          nameEdited.current = value !== initialName.current;
          setName(value);
        })}
        <Text style={style.label}>Email · Chỉ đọc</Text><Text style={style.body}>{profile.email}</Text>
        {needsProfileCheck ? <Action label="Kiểm tra hồ sơ" disabled={busy} onPress={() => reload(true)} />
          : <Action label={busy ? 'Đang lưu…' : 'Lưu'} disabled={busy || imageState === 'error'} onPress={save} />}
      </>}
      {!terminal && screen === 'password' && <>
        {field('Mật khẩu hiện tại', current, 'currentPassword', setCurrent, true)}
        {field('Mật khẩu mới', next, 'newPassword', setNext, true)}
        <Text style={style.body}>Từ 15 đến 128 ký tự.</Text>
        {field('Xác nhận mật khẩu mới', confirmation, 'confirmation', setConfirmation, true)}
        {seconds > 0 && <Text accessibilityRole="alert" style={style.notice}>Đổi mật khẩu bị khóa tạm. Thử lại sau {Math.floor(seconds / 60)} phút {seconds % 60} giây.</Text>}
        <Action label={busy ? 'Đang đổi mật khẩu…' : 'Đổi mật khẩu'} disabled={busy || seconds > 0} onPress={submitPassword} />
      </>}
      {notice?.next !== 'leave' && <Action label={screen === 'profile' ? 'Về bảng tin' : 'Quay lại'} secondary disabled={busy}
        onPress={notice?.next === 'login' && profile ? discard : back} />}
    </ScrollView>
  </SafeAreaView>;
}

const style = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' }, content: { padding: 24, gap: 12 },
  heading: { color: '#10192C', fontSize: 23, fontWeight: '700', marginBottom: 8 },
  label: { fontSize: 15, fontWeight: '600', color: '#10192C' }, body: { fontSize: 15, color: '#506279' },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#EEF5FF', alignItems: 'center', justifyContent: 'center' },
  smallAvatar: { width: 36, height: 36, borderRadius: 18 }, initial: { color: '#1E4BDD', fontWeight: '700' },
  notice: { color: '#294782', backgroundColor: '#EEF5FF', borderRadius: 12, padding: 12 },
  error: { color: '#A72735', fontSize: 14 },
  input: { minHeight: 48, borderRadius: 11, borderWidth: 1, borderColor: '#D8E3F2', paddingHorizontal: 14, color: '#10192C' },
  button: { minHeight: 48, borderRadius: 11, backgroundColor: '#1E4BDD', alignItems: 'center', justifyContent: 'center', padding: 8 },
  secondary: { backgroundColor: '#FFFFFF', borderColor: '#D8E3F2', borderWidth: 1 },
  disabled: { backgroundColor: '#E5EDFA' },
  buttonLabel: { fontWeight: '700', fontSize: 16, color: '#FFFFFF' }, secondaryLabel: { color: '#1E4BDD' },
});
