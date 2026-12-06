import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from './MobileUI';
import {
  emailVerificationToken, gatewayMode, gatewayReadTimeoutMs, login, register, requestVerificationEmail, revoke,
  verifyAccountEmail, type LocalSession,
} from './identity-api';
import { restoreSession } from './offline/session';
import { clearStagingSession, restoreStagingSession, saveStagingSession } from './staging-session';
import { getMyPost, MyPostsError } from './my-posts-api';
import { readWithTimeout } from './post-detail-requests';
import ClaimChatFlow, { type ClaimChatTarget } from './claims/ClaimChatFlow';
import PostDetail from './PostDetail';
import ProfileFlow from './ProfileFlow';
import MyPostsFlow from './MyPostsFlow';
import FoundPostFlow from './FoundPostFlow';
import FoundPostSearch from './FoundPostSearch';
import LostPostFlow from './LostPostFlow';

type Screen = 'search' | 'feed' | 'register' | 'verified' | 'login' | 'detail' | 'admin' | 'profile' | 'myPosts'
  | 'checkEmail' | 'verifyEmail' | 'resendEmail' | 'postMenu' | 'foundPost' | 'lostPost' | 'claimChat';
type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };
export type FeedActions = {
  openRegistration?: () => void;
  openLogin: () => void;
  openSearch: () => void;
  openPost: (postId: string) => void;
  openAdmin?: () => void;
  openProfile?: () => void;
  openPostMenu?: () => void;
  openMyClaims?: () => void;
  openInbox?: () => void;
  signedIn: boolean;
  pending: boolean;
  message?: string;
};

const headings = {
  register: 'Đăng ký tài khoản', verified: 'Tài khoản đã tạo', login: 'Đăng nhập', admin: 'Quản trị',
  checkEmail: 'Kiểm tra email', verifyEmail: 'Xác thực email', resendEmail: 'Gửi lại email xác thực',
};

function Action({ label, onPress, disabled, secondary = false, testID }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; testID?: string;
}) {
  return <Button title={label} onPress={onPress} disabled={disabled} testID={testID} tone={secondary ? 'plain' : 'primary'} />;
}

export default function RegistrationFlow({ feed }: { feed: (actions: FeedActions) => ReactNode }) {
  const staging = gatewayMode === 'https';
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const verificationToken = useRef<string>(undefined);
  const [feedback, setFeedback] = useState<Feedback>();
  const [verificationLink, setVerificationLink] = useState('');
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [session, setSession] = useState<LocalSession>();
  const [startup, setStartup] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [postId, setPostId] = useState<string>();
  const [claimTarget, setClaimTarget] = useState<ClaimChatTarget>();
  const uncertainClaims = useRef(new Set<string>());
  const [claimAccess, setClaimAccess] = useState<{ postId: string; token: string; kind: 'owner' | 'claimant' | 'error' }>();
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const remaining = Math.max(0, Math.ceil(((loginRetryByEmail[normalizedEmail] ?? 0) - now) / 1000));

  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumeDetail = useRef<string | undefined>(undefined);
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
    if (next !== 'verifyEmail') {
      verificationToken.current = undefined;
      setVerificationLink('');
    }
    setScreen(next);
  }, [cancel]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), staging ? gatewayReadTimeoutMs : 60_000);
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
  }, [staging]);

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
    let cancelled = false;
    void (async () => {
      try {
        const saved = staging ? await restoreStagingSession() : restoreSession();
        if (cancelled) return;
        setSession(saved);
        setStartup('ready');
      } catch {
        if (!cancelled) setStartup('failed');
      }
    })();
    return () => { cancelled = true; };
  }, [staging, startup]);

  const confirmEmail = useCallback((pastedLink?: string) => {
    const token = verificationToken.current ?? (pastedLink && emailVerificationToken(pastedLink));
    if (!token) {
      setFeedback({ kind: 'invalid', message: 'Hãy dán toàn bộ liên kết xác thực từ email.' });
      return;
    }
    void run(signal => verifyAccountEmail({ token }, signal), response => {
      if (response.status === 204) navigate('verified');
      else if (response.status === 400 || response.status === 410) {
        verificationToken.current = undefined;
        setVerificationLink('');
        setFeedback({ kind: 'expired', message: 'Liên kết không còn hiệu lực. Bạn có thể yêu cầu gửi lại email.' });
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Vui lòng thử lại.' });
    });
  }, [navigate, run]);

  useEffect(() => {
    if (!staging) return;
    let listening = true;
    let receivedLink = false;
    const openVerification = (url: string | null | undefined) => {
      const token = url && emailVerificationToken(url);
      if (!listening || !token || token === verificationToken.current) return;
      receivedLink = true;
      navigate('verifyEmail');
      verificationToken.current = token;
      confirmEmail();
    };
    const sub = Linking.addEventListener('url', ({ url }) => openVerification(url));
    void Linking.getInitialURL().then(url => {
      if (!receivedLink) openVerification(url);
    }).catch(() => undefined);
    return () => {
      listening = false;
      sub.remove();
    };
  }, [confirmEmail, navigate, staging]);

  const invalidateSession = useCallback(() => {
    if (staging) void clearStagingSession().catch(() => undefined);
    setSession(undefined);
    setClaimTarget(undefined);
    navigate('login');
  }, [navigate, staging]);

  useEffect(() => {
    if (!staging || !session?.expiresAt) return;
    const expiresAt = Date.parse(session.expiresAt);
    let expiryTimer: ReturnType<typeof setTimeout>;
    function scheduleExpiry() {
      const remainingMs = expiresAt - Date.now();
      if (remainingMs <= 0) {
        if (screen === 'claimChat' && claimTarget && 'postId' in claimTarget) resumeDetail.current = claimTarget.postId;
        invalidateSession();
      }
      else expiryTimer = setTimeout(scheduleExpiry, Math.min(remainingMs, 2_147_483_647));
    }
    scheduleExpiry();
    return () => clearTimeout(expiryTimer);
  }, [claimTarget, invalidateSession, screen, session?.expiresAt, staging]);

  const token = session?.accessToken;
  useEffect(() => {
    if (!staging || screen !== 'detail' || !postId || !token) return;
    setClaimAccess(undefined);
    return readWithTimeout<'owner' | 'claimant' | 'expired'>(async signal => {
      try {
        await getMyPost(token, postId, signal);
        return 'owner';
      } catch (error) {
        if (error instanceof MyPostsError && error.status === 404) return 'claimant';
        if (error instanceof MyPostsError && error.status === 401) return 'expired';
        throw error;
      }
    }, kind => {
      if (kind === 'expired') invalidateSession();
      else setClaimAccess({ postId, token, kind });
    }, () => setClaimAccess({ postId, token, kind: 'error' }), gatewayReadTimeoutMs);
  }, [accessAttempt, invalidateSession, postId, screen, staging, token]);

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
    const resending = screen === 'resendEmail';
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
      void run(async signal => {
        const result = await login({ email: normalizedEmail, password }, signal);
        if (staging && result.session) await saveStagingSession(result.session, signal);
        return result;
      }, result => {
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
          const detail = resumeDetail.current;
          const next = resumePost.current?.screen ?? resumeMyPosts.current
            ?? (detail ? 'detail' : issued.role === 'admin' ? 'admin' : 'feed');
          resumeMyPosts.current = undefined;
          resumeDetail.current = undefined;
          if (next === 'detail') setPostId(detail);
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
    if (resending) {
      void run(signal => requestVerificationEmail({ email: normalizedEmail }, signal), response => {
        if (response.status === 202) navigate('checkEmail');
        else if (response.status === 429) {
          const delay = Number(response.headers.get('Retry-After'));
          setFeedback({ kind: 'retry', message: Number.isSafeInteger(delay) && delay > 0
            ? `Bạn có thể gửi lại sau ${delay} giây.` : 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.' });
        } else if (response.status === 400) {
          setInvalidField('email');
          setFeedback({ kind: 'invalid', message: 'Hãy nhập địa chỉ email hợp lệ.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa gửi được yêu cầu. Vui lòng thử lại.' });
      });
      return;
    }
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (staging && response.status === 202) {
        navigate('checkEmail');
      } else if (!staging && response.status === 201) {
        navigate('verified');
      } else if (!staging && response.status === 409) {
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
    resumeDetail.current = undefined;
    resumePost.current = null;
    setMyPostTarget(undefined);
    setPostId(undefined);
    setClaimTarget(undefined);
    navigate('feed');
  }

  function openClaimChat(target: ClaimChatTarget) {
    setClaimTarget(target);
    navigate('claimChat');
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
    void run(async signal => {
      const response = await revoke(session.accessToken, signal);
      if (staging && !signal.aborted && (response.status === 204 || response.status === 401)) await clearStagingSession();
      return response;
    }, response => {
      if (response.status === 204 || response.status === 401) {
        setSession(undefined);
        openFeed();
      } else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  if (startup !== 'ready') return <MobileScreen>
    <View style={styles.content}>
      {startup === 'loading' ? <ActivityIndicator accessibilityLabel="Đang mở ứng dụng" /> : <>
        <Text accessibilityRole="alert">{staging ? 'Chưa mở được phiên đăng nhập trên thiết bị.' : 'Chưa mở được dữ liệu trên thiết bị.'}</Text>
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
      openInbox: staging && session ? () => openClaimChat({ screen: 'inbox' }) : undefined,
      openMyClaims: staging && session ? () => openClaimChat({ screen: 'myClaims' }) : undefined,
      signedIn: Boolean(session),
      pending,
      message: feedback?.message,
    });

    if (screen === 'claimChat' && session && claimTarget) {
      const targetPostId = 'postId' in claimTarget ? claimTarget.postId : undefined;
      const claimKey = JSON.stringify([session.accountId, targetPostId]);
      return <ClaimChatFlow key={JSON.stringify([session.accessToken, claimTarget.screen, targetPostId])}
        session={session} target={claimTarget} initiallyUncertain={uncertainClaims.current.has(claimKey)}
        onUncertainChange={uncertain => {
          if (uncertain) uncertainClaims.current.add(claimKey);
          else uncertainClaims.current.delete(claimKey);
        }} onLogin={() => {
          resumeDetail.current = targetPostId;
          invalidateSession();
        }} onBack={() => {
          if (targetPostId) navigate('detail');
          else openFeed();
        }} />;
    }
    if (screen === 'claimChat') return null;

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
      invalidateSession();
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
      onLogin={invalidateSession} /> : null;
    if (screen === 'detail' && postId) {
      const access = claimAccess?.postId === postId && claimAccess.token === token ? claimAccess.kind : undefined;
      const mayRequestClaim = staging && (!session || access === 'claimant');
      return <PostDetail key={JSON.stringify([postId, session?.accountId, token])} postId={postId}
        token={token}
        backLabel={searchOpen ? 'Quay lại kết quả' : undefined}
        onBack={searchOpen ? returnToSearch : openFeed}
        onRequestClaim={mayRequestClaim ? () => {
          if (session) openClaimChat({ screen: 'claim', postId });
          else {
            resumeDetail.current = postId;
            navigate('login');
          }
        } : undefined}
        onReviewClaims={access === 'owner' ? () => openClaimChat({ screen: 'review', postId }) : undefined}
        claimAccessError={access === 'error' ? () => setAccessAttempt(current => current + 1) : undefined} />;
    }
    if (screen === 'detail') return null;
    const credentials = screen === 'register' || screen === 'login';
    const form = credentials || screen === 'resendEmail';
    const primaryLabel = screen === 'register' ? 'Đăng ký' : screen === 'resendEmail' ? 'Gửi lại email' : 'Đăng nhập';

    return (
      <MobileScreen>
        <Header title={screen === 'verified' && staging ? 'Xác thực thành công' : headings[screen]} onBack={openFeed} backLabel="Về bảng tin" />
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.hero}>
              <View style={styles.brandMark}><Icon name="item" color={colors.surface} size={26} /></View>
              <Text style={styles.brand}>Campus Lost &amp; Found</Text>
            </View>
            <View style={styles.card}>
              {form && <>
                {screen === 'login' && staging && <Text style={styles.hint}>Dùng tài khoản đã xác thực email.</Text>}
                {!staging && <Text style={styles.hint}>Tài khoản và dữ liệu chỉ được lưu trên thiết bị này.</Text>}
                <Text style={styles.label}>Email</Text>
                <TextInput accessibilityLabel="Email" value={email} onChangeText={value => edit('email', value)}
                  keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                  style={[styles.input, invalidField === 'email' && styles.invalid]} />
                {invalidField === 'email' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
                {credentials && <>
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
                <ActivityIndicator color={colors.accent} />
                <Text style={styles.body}>{screen === 'login' ? 'Đang đăng nhập…' : screen === 'verifyEmail' ? 'Đang xác thực…' : 'Đang xử lý…'}</Text>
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
              {screen === 'checkEmail' && <>
                <Text style={styles.body}>Đã tiếp nhận yêu cầu. Hãy sao chép liên kết xác thực trong email.</Text>
                <Action label="Nhập liên kết xác thực" onPress={() => navigate('verifyEmail')} />
                <Action secondary label="Gửi lại email xác thực" onPress={() => navigate('resendEmail')} />
                <Action label="Đăng nhập" onPress={() => navigate('login')} />
              </>}
              {screen === 'verifyEmail' && !pending && <>
                <TextInput accessibilityLabel="Liên kết xác thực" placeholder="Dán liên kết từ email"
                  value={verificationLink} onChangeText={setVerificationLink}
                  autoCapitalize="none" autoCorrect={false} style={styles.input} />
                <Action label="Xác thực email" onPress={() => confirmEmail(verificationLink)} />
                <Action secondary label="Gửi lại email xác thực" onPress={() => navigate('resendEmail')} />
                <Action secondary label="Đăng nhập" onPress={() => navigate('login')} />
              </>}
              {screen === 'login' && staging && <Action secondary label="Gửi lại email xác thực"
                onPress={() => navigate('resendEmail')} disabled={pending} />}
              {screen === 'login' && staging && <Action secondary label="Nhập liên kết xác thực"
                onPress={() => navigate('verifyEmail')} disabled={pending} />}
              {screen === 'verified' && <>
                <Text style={[styles.body, styles.notice]}>{staging
                  ? 'Email đã được xác thực. Bạn có thể đăng nhập.' : 'Tài khoản đã được tạo trên thiết bị.'}</Text>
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
