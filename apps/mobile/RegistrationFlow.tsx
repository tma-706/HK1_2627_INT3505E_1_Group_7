import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from './MobileUI';
import { login, register, revoke, type LocalSession } from './identity-api';
import { restoreSession } from './offline/session';
import PostDetail from './PostDetail';
import ProfileFlow from './ProfileFlow';
import MyPostsFlow from './MyPostsFlow';
import FoundPostFlow from './FoundPostFlow';
import FoundPostSearch from './FoundPostSearch';
import LostPostFlow from './LostPostFlow';

type Screen = 'search' | 'feed' | 'register' | 'verified' | 'login' | 'detail' | 'admin' | 'profile' | 'myPosts'
  | 'postMenu' | 'foundPost' | 'lostPost';
type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };
export type FeedActions = {
  openRegistration: () => void;
  openLogin: () => void;
  openSearch: () => void;
  openPost: (postId: string) => void;
  openAdmin?: () => void;
  openProfile?: () => void;
  openPostMenu?: () => void;
  signedIn: boolean;
  pending: boolean;
  message?: string;
};

const headings = {
  register: 'Đăng ký tài khoản', verified: 'Tài khoản đã tạo', login: 'Đăng nhập', admin: 'Quản trị',
};

function Action({ label, onPress, disabled, secondary = false, testID }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; testID?: string;
}) {
  return <Button title={label} onPress={onPress} disabled={disabled} testID={testID} tone={secondary ? 'plain' : 'primary'} />;
}

export default function RegistrationFlow({ feed }: { feed: (actions: FeedActions) => ReactNode }) {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [session, setSession] = useState<LocalSession>();
  const [startup, setStartup] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [postId, setPostId] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const remaining = Math.max(0, Math.ceil(((loginRetryByEmail[normalizedEmail] ?? 0) - now) / 1000));

  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean; returnToProfile?: boolean }>();

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }, []);

  const navigate = useCallback((next: Screen) => {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    setPassword('');
    setNow(Date.now());
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, [cancel]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), 60_000);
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

  useEffect(() => () => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
  }, []);

  const cooling = screen === 'login' && remaining > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling]);

  useEffect(() => {
    if (startup !== 'loading') return;
    try {
      setSession(restoreSession());
      setStartup('ready');
    } catch {
      setStartup('failed');
    }
  }, [startup]);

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
          const next = resumePost.current?.screen ?? resumeMyPosts.current ?? (issued.role === 'admin' ? 'admin' : 'feed');
          resumeMyPosts.current = undefined;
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
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (response.status === 201) {
        navigate('verified');
      } else if (response.status === 409) {
        setInvalidField('email');
        setFeedback({ kind: 'invalid', message: 'Email này đã có tài khoản trên thiết bị.' });
      } else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
      } else setFeedback({ kind: 'retry', message: 'Tạm thời chưa xử lý được yêu cầu. Vui lòng thử lại.' });
    });
  }

  const returnToSearch = useCallback(() => {
    setPostId(undefined);
    navigate('search');
  }, [navigate]);

  function openFeed() {
    setSearchOpen(false);
    resumeMyPosts.current = undefined;
    resumePost.current = null;
    setMyPostTarget(undefined);
    setPostId(undefined);
    navigate('feed');
  }

  useEffect(() => {
    if (screen !== 'postMenu') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      openFeed();
      return true;
    });
    return () => back.remove();
  });

  function logout() {
    if (!session) return;
    void run(signal => revoke(session.accessToken, signal), response => {
      if (response.status === 204 || response.status === 401) {
        setSession(undefined);
        openFeed();
      } else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  if (startup !== 'ready') return <MobileScreen>
    <View style={styles.content}>
      {startup === 'loading' ? <ActivityIndicator accessibilityLabel="Đang mở ứng dụng" /> : <>
        <Text accessibilityRole="alert">Chưa mở được dữ liệu trên thiết bị.</Text>
        <Button title="Thử lại" onPress={() => setStartup('loading')} />
      </>}
    </View>
  </MobileScreen>;

  return <View style={styles.flex}>
    {searchOpen && <View style={[StyleSheet.absoluteFill, screen !== 'search' && styles.hiddenSearch]}
      pointerEvents={screen === 'search' ? 'auto' : 'none'}
      accessibilityElementsHidden={screen !== 'search'}
      importantForAccessibility={screen === 'search' ? 'auto' : 'no-hide-descendants'}>
      <FoundPostSearch visible={screen === 'search'} onBack={openFeed} onOpenPost={id => {
        setPostId(id);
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
        navigate('detail');
      },
      openAdmin: session?.role === 'admin' ? () => navigate('admin') : undefined,
      openProfile: session ? () => navigate('profile') : undefined,
      openPostMenu: session ? () => { resumePost.current = null; navigate('postMenu'); } : undefined,
      signedIn: Boolean(session),
      pending,
      message: feedback?.message,
    });

    if (screen === 'postMenu') return session ? <MobileScreen>
      <Header title="Đăng bài" onBack={openFeed} backLabel="Về bảng tin" />
      <View style={styles.postChoices}>
        {([
          { title: 'Báo mất', description: 'Tôi làm mất đồ', icon: 'search', screen: 'lostPost' },
          { title: 'Báo nhặt', description: 'Tôi nhặt được đồ', icon: 'item', screen: 'foundPost' },
        ] as const).map(choice => <Pressable key={choice.screen} accessibilityRole="button" accessibilityLabel={choice.title}
          onPress={() => navigate(choice.screen)}
          style={({ pressed }) => [styles.postChoice, pressed && styles.postChoicePressed]}>
          <View style={styles.postChoiceIcon}><Icon name={choice.icon} color={colors.accent} /></View>
          <View style={styles.postChoiceText}>
            <Text style={styles.postChoiceTitle}>{choice.title}</Text>
            <Text style={styles.body}>{choice.description}</Text>
          </View>
          <Icon name="next" color={colors.muted} />
        </Pressable>)}
      </View>
    </MobileScreen> : null;

    if (screen === 'foundPost' || screen === 'lostPost') {
      if (!session) return null;
      const PostFlow = screen === 'foundPost' ? FoundPostFlow : LostPostFlow;
      const type = screen === 'foundPost' ? 'found' : 'lost';
      return <PostFlow key={session.accessToken} token={session.accessToken}
        resumeId={resumePost.current?.accountId === session.accountId ? resumePost.current.draftId : undefined}
        resumeQuestions={resumePost.current?.accountId === session.accountId && resumePost.current.editQuestions}
        onBack={() => { resumePost.current = null; navigate('postMenu'); }}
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

    function loginForPosts(destination: 'myPosts' | 'profile') {
      resumeMyPosts.current = destination;
      setSession(undefined);
      navigate('login');
    }

    function loginForQuestions(id: string, returnToProfile = false) {
      if (!session) return;
      setMyPostTarget({ accountId: session.accountId, type: 'found', postId: id, editQuestions: true, returnToProfile });
      loginForPosts('myPosts');
    }

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      initialEditQuestions={myPostTarget?.editQuestions}
      onBack={() => {
        if (!myPostTarget || myPostTarget.returnToProfile) { setMyPostTarget(undefined); navigate('profile'); }
        else openFeed();
      }}
      onQuestionLogin={id => loginForQuestions(id, myPostTarget?.returnToProfile)}
      onLogin={() => loginForPosts('myPosts')} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed} onLogout={logout} logoutPending={pending} logoutMessage={feedback?.message}
      renderPosts={(identity, openSettings) => <MyPostsFlow token={session.accessToken}
        profileHeader={identity} onSettings={openSettings} onBack={openFeed}
        onLogin={() => loginForPosts('profile')} onQuestionLogin={id => loginForQuestions(id, true)} />}
      onLogin={() => { setSession(undefined); navigate('login'); }} /> : null;
    if (screen === 'detail' && postId) return (
      <PostDetail key={JSON.stringify([postId, session?.accountId, session?.accessToken])} postId={postId}
        token={session?.accessToken}
        backLabel={searchOpen ? 'Quay lại kết quả' : undefined}
        onBack={searchOpen ? returnToSearch : openFeed} />
    );
    if (screen === 'detail') return null;
    const form = screen === 'register' || screen === 'login';
    const primaryLabel = screen === 'register' ? 'Đăng ký' : 'Đăng nhập';

    return (
      <MobileScreen>
        <Header title={headings[screen]} onBack={openFeed} backLabel="Về bảng tin" />
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.hero}>
              <View style={styles.brandMark}><Icon name="item" color={colors.surface} size={26} /></View>
              <Text style={styles.brand}>Campus Lost &amp; Found</Text>
            </View>
            <View style={styles.card}>
              {form && <>
                <Text style={styles.hint}>Tài khoản và dữ liệu chỉ được lưu trên thiết bị này.</Text>
                <Text style={styles.label}>Email</Text>
                <TextInput accessibilityLabel="Email" value={email} onChangeText={value => edit('email', value)}
                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                  style={[styles.input, invalidField === 'email' && styles.invalid]} />
                {invalidField === 'email' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
                <Text style={styles.label}>Mật khẩu</Text>
                <TextInput accessibilityLabel="Mật khẩu" value={password} onChangeText={value => edit('password', value)}
                  secureTextEntry autoCapitalize="none" autoCorrect={false}
                  autoComplete={screen === 'register' ? 'new-password' : 'current-password'}
                  style={[styles.input, invalidField === 'password' && styles.invalid]} />
                {invalidField === 'password'
                  ? <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>
                  : screen === 'register' && <Text style={styles.hint}>Từ 15 đến 128 ký tự.</Text>}
              </>}
              {pending && <View style={styles.notice} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.accent} />
                <Text style={styles.body}>{screen === 'login' ? 'Đang đăng nhập…' : 'Đang xử lý…'}</Text>
              </View>}
              {feedback && !invalidField && <Text accessibilityRole="alert" style={styles.alert}>{feedback.message}</Text>}
              {form && <>
                {cooling && <Text accessibilityLiveRegion="polite" style={styles.body}>
                  {`Đăng nhập tạm thời bị khóa. Có thể thử lại sau ${remaining} giây.`}
                </Text>}
                <Action label={feedback?.kind === 'retry' ? 'Thử lại' : primaryLabel}
                  onPress={() => submitForm()} disabled={pending || cooling} />
                {cooling && <Action secondary label="Đã mở khóa? Thử lại"
                  onPress={() => submitForm(true)} disabled={pending} />}
              </>}
              {screen === 'verified' && <>
                <Text style={[styles.body, styles.notice]}>Tài khoản đã được tạo trên thiết bị.</Text>
                <Action label="Đăng nhập" onPress={() => navigate('login')} />
              </>}
              {screen === 'admin' && <>
                <Text style={styles.body}>Phiên Admin đã được xác nhận. Các chức năng quản trị đang chờ triển khai.</Text>
                <Action label="Đăng xuất" onPress={logout} disabled={pending} />
              </>}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </MobileScreen>
    );
  }
}

const styles = StyleSheet.create({
  hiddenSearch: { opacity: 0 },
  flex: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 18, paddingBottom: 32, gap: 16 },
  hero: { width: '100%', maxWidth: 440, minHeight: 128, borderRadius: 26, gap: 10, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.dark, padding: 18, marginTop: 10 },
  brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  brand: { color: colors.surface, fontSize: 23, fontWeight: '800', textAlign: 'center', letterSpacing: -0.6 },
  card: { width: '100%', maxWidth: 440, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1,
    borderRadius: 24, padding: 20, gap: 12 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 14 },
  input: { borderColor: colors.border, borderWidth: 1, borderRadius: 15, minHeight: 48, color: colors.ink,
    backgroundColor: colors.canvas, padding: 12, fontSize: 16 },
  invalid: { borderColor: colors.error },
  alert: { color: colors.error, fontSize: 15, lineHeight: 21 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.soft, padding: 12, borderRadius: 15 },
  postChoices: { padding: 18, gap: 12 },
  postChoice: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: 23, padding: 14, gap: 12 },
  postChoicePressed: { backgroundColor: colors.soft },
  postChoiceIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  postChoiceText: { flex: 1, gap: 2 },
  postChoiceTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
});
