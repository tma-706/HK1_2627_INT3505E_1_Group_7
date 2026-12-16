import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler } from 'react-native';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { selectPhoto, type PendingPhoto } from '../media/image-upload';
import { changePassword, loadProfile, prepareAvatar, ProfileError, saveProfile, type Profile, type ProfileUpdate } from './profile-api';

type Screen = 'profile' | 'settings' | 'edit' | 'password';
type Notice = { message: string; field?: string; next?: 'login' | 'leave' };
type DraftImage = { abort: AbortController; photo: PendingPhoto; result: Promise<string | null> };

export function useProfile(token: string, onBack: () => void, onLogin: () => void) {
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

  const goBack = notice?.next === 'login' && profile ? discard : back;
  useEffect(() => {
    if (profile && !notice?.next && screen === 'profile') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  });

  function editProfile() {
    if (!profile) return;
    initialName.current = profile.displayName;
    nameEdited.current = false;
    setName(profile.displayName);
    setNotice(undefined);
    setScreen('edit');
  }

  function editName(value: string) {
    nameEdited.current = value !== initialName.current;
    setName(value);
  }

  return {
    profile, screen, setScreen, busy, notice, setNotice, reload, goBack,
    editProfile, name, editName, showSavedProfile, needsProfileCheck, choose, image, imageState,
    startAvatar, clearImage, save, current, next, setCurrent, setNext, seconds, submitPassword,
  };
}
