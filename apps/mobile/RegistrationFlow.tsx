import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  login, passwordResetLink, register, requestPasswordReset, resend, resetPassword, revoke, verificationLink, verify,
} from './identity-api';
import type { PasswordSession } from './identity-api.generated';
import PostDetail from './PostDetail';
import ProfileFlow from './ProfileFlow';
import MyPostsFlow from './MyPostsFlow';
import FoundPostFlow from './FoundPostFlow';
import FoundPostSearch from './FoundPostSearch';
import LostPostFlow from './LostPostFlow';

type Screen = 'search' | 'feed' | 'register' | 'checkMail' | 'resend' | 'verify' | 'verified' | 'login' | 'detail' | 'admin' | 'profile' | 'myPosts'
  | 'postMenu' | 'foundPost' | 'lostPost'
  | 'resetRequest' | 'resetMail' | 'resetPassword' | 'resetExpired' | 'resetInvalid' | 'resetDone';
type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };
export type FeedActions = {
  openRegistration: () => void;
  openLogin: () => void;
  openSearch: () => void;
  openPost: (postId: string) => void;
  openAdmin?: () => void;
  openProfile?: () => void;
  openPostMenu?: () => void;
  logout?: () => void;
  pending: boolean;
  message?: string;
};

const headings = {
  register: 'Đăng ký tài khoản', checkMail: 'Kiểm tra email', resend: 'Gửi lại email xác thực',
  verify: 'Xác thực email', verified: 'Xác thực thành công', login: 'Đăng nhập', admin: 'Quản trị',
  resetRequest: 'Đặt lại mật khẩu', resetMail: 'Kiểm tra email', resetPassword: 'Tạo mật khẩu mới',
  resetExpired: 'Liên kết không còn hiệu lực', resetInvalid: 'Không thể mở liên kết',
  resetDone: 'Đã đặt lại mật khẩu',
};

function Action({ label, onPress, disabled, secondary = false, testID }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; testID?: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} testID={testID}
      onPress={onPress} style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

export default function RegistrationFlow({ feed }: { feed: (actions: FeedActions) => ReactNode }) {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password'>();
  const [mailboxUnavailable, setMailboxUnavailable] = useState(false);
  const [retryByEmail, setRetryByEmail] = useState<Record<string, number>>({});
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [resetRetryByEmail, setResetRetryByEmail] = useState<Record<string, number>>({});
  const [session, setSession] = useState<PasswordSession>();
  const [postId, setPostId] = useState<string>();
  const [resumeClaim, setResumeClaim] = useState(false);
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const verificationToken = useRef<string | null>(null);
  const resetToken = useRef<string | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const requestingReset = screen === 'resetRequest' || screen === 'resetMail';
  const deadlines = requestingReset ? resetRetryByEmail : screen === 'login' ? loginRetryByEmail : retryByEmail;
  const remaining = Math.max(0, Math.ceil(((deadlines[normalizedEmail] ?? 0) - now) / 1000));

  const resumeMyPosts = useRef(false);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean }>();

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }, []);

  const navigate = useCallback((next: Screen) => {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    setMailboxUnavailable(false);
    setPassword('');
    setNow(Date.now());
    verificationToken.current = null;
    resetToken.current = null;
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, [cancel]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch {
      if (active.current === controller) {
        setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả. Vui lòng thử lại.' });
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }, []);

  const submitVerification = useCallback((token: string | null) => {
    if (active.current && verificationToken.current === token) return;
    cancel();
    verificationToken.current = token;
    setPassword('');
    setScreen('verify');
    if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) {
      verificationToken.current = null;
      setFeedback({ kind: 'invalid', message: 'Liên kết xác thực không hợp lệ.' });
      return;
    }
    void run(signal => verify({ token }, signal), response => {
      if (response.status === 204) navigate('verified');
      else if (response.status === 410 || response.status === 400) {
        verificationToken.current = null;
        setFeedback(response.status === 410
          ? { kind: 'expired', message: 'Liên kết đã hết hạn hoặc đã được dùng. Bạn có thể yêu cầu gửi lại email.' }
          : { kind: 'invalid', message: 'Liên kết xác thực không hợp lệ.' });
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Bạn có thể thử lại.' });
    });
  }, [cancel, navigate, run]);

  const openResetLink = useCallback((token: string | null) => {
    if (token && token === resetToken.current) return;
    if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) {
      navigate('resetInvalid');
      return;
    }
    navigate('resetPassword');
    resetToken.current = token;
  }, [navigate]);

  useEffect(() => {
    let seenEvent = false;
    let disposed = false;
    const handleLink = (url: string) => {
      const reset = passwordResetLink(url);
      if (reset) {
        openResetLink(reset.token);
        return;
      }
      const link = verificationLink(url);
      if (link) submitVerification(link.token);
    };
    const subscription = Linking.addEventListener('url', ({ url }) => {
      seenEvent = true;
      handleLink(url);
    });
    void Linking.getInitialURL().then(url => {
      if (url && !disposed && !seenEvent) handleLink(url);
    }).catch(() => {});
    return () => {
      disposed = true;
      subscription.remove();
      const controller = active.current;
      active.current = null;
      controller?.abort();
    };
  }, [openResetLink, submitVerification]);

  const cooling = (screen === 'resend' || screen === 'login' || requestingReset) && remaining > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling]);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => {
      setSession(undefined);
      if (screen === 'myPosts') {
        resumeMyPosts.current = true;
        navigate('login');
        setFeedback({ kind: 'expired', message: 'Phiên đã hết hạn. Hãy đăng nhập lại để tiếp tục.' });
      } else if (screen === 'foundPost' || screen === 'lostPost' || screen === 'postMenu') {
        navigate('login');
      } else if (screen === 'admin' || screen === 'profile') navigate('login');
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [navigate, screen, session]);

  function edit(field: 'email' | 'password', value: string) {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    if (field === 'email') {
      setEmail(value);
      setNow(Date.now());
    } else setPassword(value);
  }

  function submitForm(earlyLoginRetry = false) {
    if (active.current || (cooling && !earlyLoginRetry)) return;
    const registration = screen === 'register';
    if (!/^[^\s@]+@[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      setInvalidField('email');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập địa chỉ email hợp lệ.' });
      return;
    }
    const passwordLength = [...password].length;
    if (registration && (passwordLength < 15 || passwordLength > 128)) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Mật khẩu cần có từ 15 đến 128 ký tự.' });
      return;
    }
    if (screen === 'login' && !password) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập mật khẩu.' });
      return;
    }
    setInvalidField(undefined);
    if (requestingReset) {
      void run(signal => requestPasswordReset({ email: normalizedEmail }, signal), response => {
        if (response.status === 202) navigate('resetMail');
        else if (response.status === 429) {
          const seconds = Number(response.headers.get('Retry-After'));
          if (Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 900) {
            const receivedAt = Date.now();
            setNow(receivedAt);
            setResetRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + seconds * 1000 }));
          } else setFeedback({ kind: 'retry', message: 'Đã đạt hạn mức gửi lại. Bạn có thể thử lại sau.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Hãy kiểm tra địa chỉ email.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả. Hãy thử lại hoặc kiểm tra email.' });
      });
      return;
    }
    if (screen === 'login') {
      void run(signal => login({ email: normalizedEmail, password }, signal), result => {
        const { response, retryAfter, session: issued } = result;
        if (issued) {
          setSession(issued);
          setLoginRetryByEmail(previous => {
            const next = { ...previous };
            delete next[normalizedEmail];
            return next;
          });
          if (resumePost.current?.accountId !== issued.accountId) resumePost.current = null;
          if (myPostTarget?.accountId !== issued.accountId) setMyPostTarget(undefined);
          const next = resumePost.current?.screen ?? (resumeMyPosts.current ? 'myPosts'
            : postId && resumeClaim ? 'detail' : issued.role === 'admin' ? 'admin' : 'feed');
          resumeMyPosts.current = false;
          navigate(next);
        } else if (response.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 900) {
          const receivedAt = Date.now();
          setNow(receivedAt);
          setLoginRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + retryAfter * 1000 }));
        } else if (response.status === 403) {
          setFeedback({ kind: 'forbidden', message: 'Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.' });
        } else if (response.status === 401) {
          setFeedback({ kind: 'credentials', message: 'Email hoặc mật khẩu không đúng.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả đăng nhập. Bạn có thể thử lại.' });
      });
      return;
    }
    void run(signal => registration ? register({ email: normalizedEmail, password }, signal)
      : resend({ email: normalizedEmail }, signal), response => {
      if (response.status === 202) {
        navigate('checkMail');
      } else if (response.status === 429 && !registration) {
        const seconds = Number(response.headers.get('Retry-After'));
        if (Number.isSafeInteger(seconds) && seconds > 0) {
          const receivedAt = Date.now();
          setNow(receivedAt);
          setRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + seconds * 1000 }));
        } else setFeedback({ kind: 'retry', message: 'Đã đạt hạn mức gửi lại. Vui lòng thử lại sau.' });
      } else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
      } else setFeedback({ kind: 'retry', message: 'Tạm thời chưa xử lý được yêu cầu. Vui lòng thử lại.' });
    });
  }

  const returnToSearch = useCallback(() => {
    setPostId(undefined);
    setResumeClaim(false);
    navigate('search');
  }, [navigate]);

  useEffect(() => {
    if (screen !== 'login' || !postId || !resumeClaim) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setResumeClaim(false);
      navigate('detail');
      return true;
    });
    return () => back.remove();
  }, [navigate, postId, resumeClaim, screen]);

  function openFeed() {
    setSearchOpen(false);
    resumeMyPosts.current = false;
    resumePost.current = null;
    setMyPostTarget(undefined);
    setPostId(undefined);
    setResumeClaim(false);
    navigate('feed');
  }

  function logout() {
    if (!session) return;
    void run(signal => revoke(session.accessToken, signal), response => {
      if (response.status === 204 || response.status === 401) {
        setSession(undefined);
        openFeed();
      } else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  function submitResetPassword() {
    const token = resetToken.current;
    if (!token || session || active.current) return;
    const length = [...password].length;
    if (length < 15 || length > 128) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Mật khẩu cần có từ 15 đến 128 ký tự.' });
      return;
    }
    setInvalidField(undefined);
    void run(signal => resetPassword({ token, newPassword: password }, signal), response => {
      if (response.status === 204) navigate('resetDone');
      else if (response.status === 410) navigate('resetExpired');
      else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Chưa thể đặt lại mật khẩu. Hãy kiểm tra dữ liệu hoặc tạo yêu cầu mới.' });
      } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả đặt lại. Bạn có thể thử lại hoặc đăng nhập bằng mật khẩu mới.' });
    });
  }

  function logoutForReset() {
    if (!session || active.current) return;
    void run(signal => revoke(session.accessToken, signal), response => {
      if (response.status === 204 || response.status === 401) setSession(undefined);
      else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  return <View style={styles.flex}>
    {searchOpen && <View style={[StyleSheet.absoluteFill, screen !== 'search' && styles.hiddenSearch]}
      pointerEvents={screen === 'search' ? 'auto' : 'none'}
      accessibilityElementsHidden={screen !== 'search'}
      importantForAccessibility={screen === 'search' ? 'auto' : 'no-hide-descendants'}>
      <FoundPostSearch visible={screen === 'search'} onBack={openFeed} onOpenPost={id => {
        setPostId(id);
        setResumeClaim(false);
        navigate('detail');
      }} />
    </View>}
    {screen !== 'search' && renderScreen(screen)}
  </View>;

  function renderScreen(screen: Exclude<Screen, 'search'>) {
    if (screen === 'feed') return feed({
      openRegistration: () => navigate('register'),
      openLogin: () => navigate('login'),
      openSearch: () => { setSearchOpen(true); navigate('search'); },
      openPost: id => {
        setPostId(id);
        setResumeClaim(false);
        navigate('detail');
      },
      openAdmin: session?.role === 'admin' ? () => navigate('admin') : undefined,
      openProfile: session ? () => navigate('profile') : undefined,
      openPostMenu: session ? () => { resumePost.current = null; navigate('postMenu'); } : undefined,
      logout: session ? logout : undefined,
      pending,
      message: feedback?.message,
    });

    if (screen === 'postMenu') return session ? <SafeAreaView style={{ flex: 1, backgroundColor: '#F8FAFC', padding: 24, gap: 12 }}>
      <Text accessibilityRole="header" style={{ fontSize: 23, fontWeight: '700', color: '#10192C' }}>Đăng bài</Text>
      <Action label="Báo mất" onPress={() => navigate('lostPost')} />
      <Action label="Báo nhặt" onPress={() => navigate('foundPost')} />
      <Action label="Về bảng tin" onPress={openFeed} secondary />
    </SafeAreaView> : null;

    if (screen === 'foundPost' || screen === 'lostPost') {
      if (!session) return null;
      const PostFlow = screen === 'foundPost' ? FoundPostFlow : LostPostFlow;
      const type = screen === 'foundPost' ? 'found' : 'lost';
      return <PostFlow key={session.accessToken} token={session.accessToken}
        resumeId={resumePost.current?.accountId === session.accountId ? resumePost.current.draftId : undefined}
        resumeQuestions={resumePost.current?.accountId === session.accountId && resumePost.current.editQuestions}
        onBack={openFeed}
        onDraftKnown={draftId => { resumePost.current = { accountId: session.accountId, screen, draftId }; }}
        onLogin={(draftId, editQuestions) => {
          resumePost.current = { accountId: session.accountId, screen, draftId, editQuestions };
          setSession(undefined);
          navigate('login');
        }}
        onMyPosts={id => {
          resumePost.current = null;
          setMyPostTarget({ accountId: session.accountId, type, postId: id });
          navigate('myPosts');
        }} />;
    }

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      initialEditQuestions={myPostTarget?.editQuestions}
      onBack={() => { if (myPostTarget) openFeed(); else navigate('profile'); }}
      onQuestionLogin={id => {
        setMyPostTarget({ accountId: session.accountId, type: 'found', postId: id, editQuestions: true });
        resumeMyPosts.current = true;
        setSession(undefined);
        navigate('login');
      }}
      onLogin={() => {
        resumeMyPosts.current = true;
        setSession(undefined);
        navigate('login');
      }} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed}
      onMyPosts={() => { setMyPostTarget(undefined); navigate('myPosts'); }}
      onLogin={() => { setSession(undefined); navigate('login'); }}
      onVerifyPassword={() => {
        void run(signal => revoke(session.accessToken, signal), response => {
          if (response.status === 204 || response.status === 401) { setSession(undefined); navigate('login'); }
        });
      }} /> : null;
    if (screen === 'detail' && postId) return (
      <PostDetail key={JSON.stringify([postId, session?.accountId, session?.expiresAt])} postId={postId}
        token={session?.accessToken} resumeClaim={resumeClaim}
        backLabel={searchOpen ? 'Quay lại kết quả' : undefined}
        onBack={searchOpen ? returnToSearch : openFeed}
        onLogin={() => { setResumeClaim(true); setSession(undefined); navigate('login'); }} />
    );
    if (screen === 'detail') return null;
    const form = screen === 'register' || screen === 'resend' || screen === 'login' || screen === 'resetRequest';
    const primaryLabel = screen === 'register' ? 'Đăng ký' : screen === 'resend' ? 'Gửi lại email'
      : screen === 'resetRequest' ? 'Gửi yêu cầu' : 'Đăng nhập';
    const goToLogin = () => navigate('login');

    async function openMailbox() {
      setMailboxUnavailable(false);
      const configured = process.env.EXPO_PUBLIC_MAILBOX_URL?.trim();
      const localOrHttps = configured && /^https:\/\/|^http:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2)(?=[:/]|$)/i.test(configured);
      const destination = localOrHttps ? configured : Platform.OS === 'ios' ? 'message://' : undefined;
      if (destination) {
        try {
          await Linking.openURL(destination);
          return;
        } catch {
          // Fall back to the manual inbox instructions if the device cannot open this destination.
        }
      }
      setMailboxUnavailable(true);
    }

    return (
      <SafeAreaView style={styles.screen}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.hero}>
              <View pointerEvents="none" style={styles.circle} />
              <View pointerEvents="none" style={styles.smallCircle} />
              <Text style={styles.brand}>Campus Lost &amp; Found</Text>
            </View>
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.heading}>{headings[screen]}</Text>
              {screen === 'login' && resumeClaim && <Text style={styles.body}>Đăng nhập để quay lại bài đã chọn.</Text>}
              {form && <>
                <Text style={styles.label}>Email</Text>
                <TextInput accessibilityLabel="Email" value={email} onChangeText={value => edit('email', value)}
                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                  style={[styles.input, invalidField === 'email' && styles.invalid]} />
                {invalidField === 'email' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
                {(screen === 'register' || screen === 'login') && <>
                  <Text style={styles.label}>Mật khẩu</Text>
                  <TextInput accessibilityLabel="Mật khẩu" value={password} onChangeText={value => edit('password', value)}
                    secureTextEntry autoCapitalize="none" autoCorrect={false}
                    autoComplete={screen === 'register' ? 'new-password' : 'current-password'}
                    style={[styles.input, invalidField === 'password' && styles.invalid]} />
                  {invalidField === 'password'
                    ? <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>
                    : screen === 'register' && <Text style={styles.hint}>Từ 15 đến 128 ký tự.</Text>}
                </>}
              </>}
              {pending && <View style={styles.notice} accessibilityLiveRegion="polite">
                <ActivityIndicator color="#1E4BDD" /><Text style={styles.body}>{screen === 'verify' ? 'Đang xác thực…'
                  : screen === 'login' ? 'Đang đăng nhập…' : screen === 'resetPassword' ? (session ? 'Đang đăng xuất…' : 'Đang đặt lại…')
                    : screen === 'resetMail' ? 'Đang gửi lại…' : 'Đang gửi yêu cầu…'}</Text>
              </View>}
              {feedback && !invalidField && <Text accessibilityRole="alert" style={styles.alert}>{feedback.message}</Text>}
              {form && <>
                {cooling && <Text accessibilityLiveRegion="polite" style={styles.body}>{screen === 'login'
                  ? `Đăng nhập tạm thời bị khóa. Có thể thử lại sau ${remaining} giây.`
                  : `Bạn có thể gửi lại sau ${remaining} giây.`}</Text>}
                <Action label={feedback?.kind === 'retry' ? 'Thử lại' : primaryLabel}
                  testID={process.env.EXPO_PUBLIC_MOBILE_PERF === '1' && screen === 'login' ? 'mobile-perf-login' : undefined}
                  onPress={() => submitForm()} disabled={pending || cooling} />
                {screen === 'login' && cooling && <Action secondary label="Đã mở khóa? Thử lại"
                  onPress={() => submitForm(true)} disabled={pending} />}
                {screen === 'login' && feedback?.kind === 'forbidden' &&
                  <Action secondary label="Gửi lại email xác thực" onPress={() => navigate('resend')} />}
                {screen === 'login' && !session && <Action secondary label="Đặt lại mật khẩu" onPress={() => navigate('resetRequest')} />}
              </>}
              {screen === 'resetMail' && <>
                <Text style={[styles.body, styles.notice]}>Yêu cầu đã được tiếp nhận. Nếu có thư đặt lại mật khẩu, hãy mở liên kết trong hộp thư.</Text>
                {cooling && <Text accessibilityLiveRegion="polite" style={styles.body}>Bạn có thể gửi lại sau {remaining} giây.</Text>}
                <Action label={feedback?.kind === 'retry' ? 'Thử lại' : 'Gửi lại email'} onPress={() => submitForm()} disabled={pending || cooling} />
                {(cooling || feedback) && <Action secondary label="Sửa email" onPress={() => navigate('resetRequest')} />}
              </>}
              {screen === 'resetPassword' && (session ? <>
                <Text style={styles.body}>Đăng xuất để tiếp tục đặt lại mật khẩu.</Text>
                <Action label="Đăng xuất" onPress={logoutForReset} disabled={pending} />
              </> : <>
                <Text style={styles.label}>Mật khẩu mới</Text>
                <TextInput accessibilityLabel="Mật khẩu mới" value={password} onChangeText={value => edit('password', value)}
                  secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password"
                  style={[styles.input, invalidField === 'password' && styles.invalid]} />
                {invalidField === 'password'
                  ? <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>
                  : <Text style={styles.hint}>Từ 15 đến 128 ký tự.</Text>}
                <Action label={feedback?.kind === 'retry' ? 'Thử lại' : 'Đặt lại mật khẩu'} onPress={submitResetPassword} disabled={pending} />
                {feedback?.kind === 'invalid' && <Action secondary label="Tạo yêu cầu mới" onPress={() => navigate('resetRequest')} />}
                {feedback?.kind === 'retry' && <Action secondary label="Về đăng nhập" onPress={goToLogin} />}
              </>)}
              {(screen === 'resetExpired' || screen === 'resetInvalid') && <>
                <Text style={[styles.body, styles.notice]}>{screen === 'resetExpired'
                  ? 'Liên kết đã hết hạn hoặc không còn dùng được.' : 'Liên kết thiếu thông tin đặt lại.'}</Text>
                <Action label="Tạo yêu cầu mới" onPress={() => navigate('resetRequest')} />
              </>}
              {screen === 'resetDone' && <>
                <Text style={[styles.body, styles.notice]}>Mật khẩu mới đã có hiệu lực.</Text>
                <Action label="Về đăng nhập" onPress={goToLogin} />
              </>}
              {requestingReset && <Action secondary label="Quay lại đăng nhập" onPress={goToLogin} />}
              {screen === 'checkMail' && <>
                <Text style={[styles.body, styles.notice]}>Yêu cầu đã được tiếp nhận. Hãy kiểm tra hộp thư và mở liên kết xác thực trong email nếu nhận được.</Text>
                <Action label="Mở hộp thư" onPress={() => void openMailbox()} />
                {mailboxUnavailable && <Text accessibilityRole="alert" style={styles.body}>Hãy mở ứng dụng email trên thiết bị để kiểm tra hộp thư.</Text>}
                <Action secondary label="Gửi lại email" onPress={() => navigate('resend')} />
              </>}
              {screen === 'verify' && !pending && <>
                {feedback?.kind === 'retry' && <Action label="Thử lại xác thực" onPress={() => submitVerification(verificationToken.current)} />}
                <Action secondary label="Gửi lại email" onPress={() => navigate('resend')} />
                {feedback?.kind === 'retry' && <Action secondary label="Đăng nhập" onPress={goToLogin} />}
              </>}
              {screen === 'verified' && <>
                <Text style={[styles.body, styles.notice]}>Email đã được xác thực. Bạn có thể đăng nhập để tiếp tục.</Text>
                <Action label="Đăng nhập" onPress={goToLogin} />
              </>}
              {screen === 'admin' && <>
                <Text style={styles.body}>Phiên Admin đã được xác nhận. Các chức năng quản trị đang chờ triển khai.</Text>
                <Action label="Đăng xuất" onPress={logout} disabled={pending} />
              </>}
              {screen === 'login' && postId && resumeClaim &&
                <Action label="Quay lại bài" secondary onPress={() => { setResumeClaim(false); navigate('detail'); }} />}
              <Action label="Về bảng tin" secondary onPress={openFeed} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  hiddenSearch: { opacity: 0 },
  flex: { flex: 1 }, screen: { flex: 1, backgroundColor: '#F1F5FC' },
  content: { flexGrow: 1, alignItems: 'center', paddingBottom: 32 },
  hero: { width: '100%', minHeight: 180, justifyContent: 'center', alignItems: 'center', overflow: 'hidden', backgroundColor: '#1E4BDD' },
  circle: { position: 'absolute', width: 260, height: 260, borderRadius: 130, top: -140, right: -50, backgroundColor: '#4067E6' },
  smallCircle: { position: 'absolute', width: 170, height: 170, borderRadius: 85, bottom: -95, left: -52, backgroundColor: '#315BE4' },
  brand: { color: '#fff', fontSize: 26, fontWeight: '700', textAlign: 'center', marginHorizontal: 18 },
  card: { width: '90%', maxWidth: 440, marginTop: -22, backgroundColor: '#fff', borderRadius: 22, padding: 22, gap: 12 },
  heading: { fontSize: 23, fontWeight: '700', color: '#172952', marginBottom: 4 },
  label: { fontSize: 15, fontWeight: '600', color: '#172952' },
  body: { fontSize: 15, lineHeight: 22, color: '#294782', flexShrink: 1 },
  hint: { color: '#41567D', fontSize: 14 },
  input: { borderColor: '#ABB8CF', borderWidth: 1, borderRadius: 12, minHeight: 48, color: '#172952', padding: 12, fontSize: 16 },
  invalid: { borderColor: '#A62A27' },
  alert: { color: '#A62A27', fontSize: 15, lineHeight: 21 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#EAF1FF', padding: 12, borderRadius: 12 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 12, backgroundColor: '#1E4BDD', padding: 10 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 16 }, secondary: { backgroundColor: '#EFF4FF' },
  secondaryText: { color: '#244BBF' }, disabled: { backgroundColor: '#556B9E' },
});
