import { loadUnreadMessages, subscribeMessageReads, type CachedCount, type UnreadMessages } from '../features/claims/message-read-state';
import MainTabs, { type MainTab } from '../shared/ui/MainTabs';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../shared/ui/MobileUI';
import {
  login, register, requestVerificationEmail, revoke,
  verifyAccountEmail, type LocalSession,
} from '../features/identity/identity-api';
import IdentityScreen, { IdentityLayout, retryDeadline, styles as identityStyles, timeLeft,
  type Feedback, type IdentityScreenName } from '../features/identity/IdentityScreen';
import { continueWithGoogle, googleEnabled, GoogleRequestError, registerGoogleAccount,
  selectGoogle, type GooglePreview } from '../features/identity/google-api';
import PasswordResetFlow from '../features/identity/PasswordResetFlow';
import { clearStagingSession, restoreStagingSession, saveStagingSession } from '../features/identity/staging-session';
import type { FeedActions } from '../features/discovery/Feed';
import { gatewayReadTimeoutMs } from '../shared/api/gateway';
import { getMyPost, MyPostsError } from '../features/posts/my-posts-api';
import { readWithTimeout } from '../shared/api/read-with-timeout';
import ClaimChatFlow, { type ClaimChatTarget } from '../features/claims/ClaimChatFlow';
import PostDetail from '../features/discovery/PostDetail';
import ProfileFlow from '../features/profile/ProfileFlow';
import MyPostsFlow from '../features/posts/MyPostsFlow';
import FoundPostFlow from '../features/posts/FoundPostFlow';
import FoundPostSearch from '../features/discovery/FoundPostSearch';
import LostPostFlow from '../features/posts/LostPostFlow';

type Screen = IdentityScreenName | 'search' | 'feed' | 'detail' | 'profile' | 'myPosts'
  | 'postMenu' | 'foundPost' | 'lostPost' | 'claimChat';

export default function AppRouter({ feed }: { feed: (actions: FeedActions) => ReactNode }) {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [googlePreview, setGooglePreview] = useState<GooglePreview>();
  const [googleMessage, setGoogleMessage] = useState<string>();
  const [googleWaiting, setGoogleWaiting] = useState(false);
  const [googleRetryAt, setGoogleRetryAt] = useState(0);
  const [password, setPassword] = useState('');
  const verificationOrigin = useRef<'login' | 'register'>('register');
  const [resetFlow, setResetFlow] = useState(false);
  const [resendDeadlines, setResendDeadlines] = useState<Record<string, number>>({});
  const [codeDeadlines, setCodeDeadlines] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState<Feedback>();
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password' | 'code'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [session, setSession] = useState<LocalSession>();
  const [messageCounts, setMessageCounts] = useState<{ accountId: string; counts: UnreadMessages }>();
  const accountId = session?.accountId;
  const messageToken = session?.accessToken;
  const unreadMessages = messageCounts && messageCounts.accountId === accountId ? messageCounts.counts : undefined;
  useEffect(() => {
    if (!accountId || !messageToken) return;
    const cache = new Map<string, CachedCount>();
    let request: AbortController | undefined;
    function refresh() {
      if (AppState.currentState !== 'active' || !accountId || !messageToken) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const deadline = setTimeout(() => controller.abort(), gatewayReadTimeoutMs);
      void loadUnreadMessages(accountId, messageToken, controller.signal, cache).then(counts => {
        if (!controller.signal.aborted) setMessageCounts({ accountId, counts });
      }).catch(() => {}).finally(() => clearTimeout(deadline));
    }
    refresh();
    const timer = setInterval(refresh, 25_000);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const unsubscribe = subscribeMessageReads(refresh);
    return () => { request?.abort(); clearInterval(timer); foreground.remove(); unsubscribe(); };
  }, [accountId, messageToken]);
  const [startup, setStartup] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [postId, setPostId] = useState<string>();
  const [claimTarget, setClaimTarget] = useState<ClaimChatTarget>();
  const uncertainClaims = useRef(new Set<string>());
  const [claimAccess, setClaimAccess] = useState<{ postId: string; token: string; kind: 'owner' | 'claimant' | 'error' }>();
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const secondsLeft = (deadlines: Record<string, number>) => Math.max(0, Math.ceil(((deadlines[normalizedEmail] ?? 0) - now) / 1000));
  const remaining = screen === 'verifyEmail' ? secondsLeft(codeDeadlines) : secondsLeft(loginRetryByEmail);
  const resendSeconds = screen === 'verifyEmail' ? secondsLeft(resendDeadlines) : 0;

  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumeDetail = useRef<string | undefined>(undefined);
  const suggestedDetail = useRef<{ accountId: string; foundId: string } | undefined>(undefined);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean; returnToProfile?: boolean }>();

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setGoogleWaiting(false);
  }, []);

  const navigate = useCallback((next: Screen) => {
    cancel();
    setFeedback(undefined);
    setGooglePreview(undefined);
    setGoogleMessage(undefined);
    setInvalidField(undefined);
    setPassword('');
    setCode('');
    setResetFlow(false);
    setNow(Date.now());
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, [cancel]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void, failed?: (error: unknown) => void, manageTimeout = true) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = manageTimeout ? setTimeout(() => controller.abort(), gatewayReadTimeoutMs) : undefined;
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch (error) {
      if (active.current === controller) {
        if (failed) failed(error);
        else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả. Vui lòng thử lại.' });
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setPending(false);
        setGoogleWaiting(false);
      }
    }
  }, []);

  useEffect(() => () => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
  }, []);

  const googleSeconds = Math.max(0, Math.ceil((googleRetryAt - now) / 1000));
  const cooling = remaining > 0 || resendSeconds > 0 || googleSeconds > 0;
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
        const saved = await restoreStagingSession();
        if (cancelled) return;
        setSession(saved);
        setStartup('ready');
      } catch {
        if (!cancelled) setStartup('failed');
      }
    })();
    return () => { cancelled = true; };
  }, [startup]);

  function editCode(value: string) {
    setInvalidField(undefined);
    setFeedback(undefined);
    setCode(value);
  }

  function confirmEmail() {
    if (remaining) return;
    if (!/^[0-9]{6}$/.test(code)) {
      setInvalidField('code');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập đủ 6 chữ số.' });
      return;
    }
    setInvalidField(undefined);
    void run(signal => verifyAccountEmail({ email: normalizedEmail, code }, signal), response => {
      if (response.status === 204) {
        navigate('login');
        setFeedback({ kind: 'success', message: 'Email đã xác thực.' });
      }
      else if (response.status === 400) {
        setInvalidField('code');
        setFeedback({ kind: 'invalid', message: 'Mã sai hoặc đã hết hạn.' });
      } else if (response.status === 429) {
        setNow(Date.now());
        setCodeDeadlines(previous => ({ ...previous, [normalizedEmail]: retryDeadline(response) }));
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Vui lòng thử lại.' });
    });
  }

  function resendCode() {
    if (resendSeconds) return;
    setInvalidField(undefined);
    void run(signal => requestVerificationEmail({ email: normalizedEmail }, signal), response => {
      if (response.status === 202) {
        setCode('');
        setFeedback({ kind: 'success', message: 'Đã tiếp nhận yêu cầu gửi lại.' });
      } else if (response.status === 429) {
        setNow(Date.now());
        setResendDeadlines(previous => ({ ...previous, [normalizedEmail]: retryDeadline(response) }));
      } else setFeedback({ kind: 'retry', message: 'Chưa gửi được yêu cầu. Vui lòng thử lại.' });
    });
  }

  function openPasswordReset() {
    navigate('login');
    setResetFlow(true);
  }

  const closePasswordReset = useCallback((address: string, success?: boolean) => {
    setEmail(address);
    navigate('login');
    if (success) setFeedback({ kind: 'success', message: 'Đã đổi mật khẩu.' });
  }, [navigate]);

  const dropSession = useCallback(() => {
    void clearStagingSession().catch(() => undefined);
    setSession(undefined);
    setClaimTarget(undefined);
  }, []);

  const invalidateSession = useCallback(() => {
    dropSession();
    navigate('login');
  }, [dropSession, navigate]);

  useEffect(() => {
    if (!session) return;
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
  }, [claimTarget, invalidateSession, screen, session?.expiresAt]);

  const token = session?.accessToken;
  useEffect(() => {
    if (screen !== 'detail' || !postId || !token) return;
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
  }, [accessAttempt, invalidateSession, postId, screen, token]);

  function edit(field: 'email' | 'password', value: string) {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    if (field === 'email') {
      setEmail(value);
      setCode('');
      setNow(Date.now());
    } else setPassword(value);
  }

  function applySession(issued: LocalSession) {
    setSession(issued);
    if (resumePost.current?.accountId !== issued.accountId) resumePost.current = null;
    if (myPostTarget?.accountId !== issued.accountId) setMyPostTarget(undefined);
    const detail = resumeDetail.current;
    const next = resumePost.current?.screen ?? resumeMyPosts.current ?? (detail ? 'detail' : 'feed');
    resumeMyPosts.current = undefined;
    resumeDetail.current = undefined;
    if (next === 'detail') setPostId(detail);
    navigate(next);
  }

  function googleFailed(error: unknown, confirming = false) {
    if (confirming) setGooglePreview(undefined);
    if (error instanceof GoogleRequestError) {
      if (error.code === 'GOOGLE_ALREADY_REGISTERED') {
        return setGoogleMessage('Tài khoản đã được tạo. Bấm Tiếp tục với Google để đăng nhập.');
      }
      if (error.code === 'GOOGLE_EMAIL_NOT_ELIGIBLE') {
        return setGoogleMessage('Hãy chọn Google khác hoặc đăng ký bằng email và mật khẩu.');
      }
      if (error.retryAfter) {
        const at = Date.now();
        setNow(at);
        setGoogleRetryAt(at + Math.min(error.retryAfter, 900) * 1000);
        return;
      }
      if (error.status === 400) return setGoogleMessage('Lượt xác thực đã hết hiệu lực. Hãy chọn lại Google.');
      if (error.status === 403) return setGoogleMessage('Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.');
    }
    if (confirming) {
      return setGoogleMessage('Chưa nhận được kết quả tạo tài khoản. Bấm Tiếp tục với Google để kiểm tra.');
    }
    setGoogleMessage('Chưa thể tiếp tục bằng Google. Bạn có thể thử lại.');
  }

  function startGoogle() {
    if (active.current || googleSeconds || screen !== 'login') return;
    setGoogleMessage(undefined);
    setGoogleWaiting(true);
    void run(async signal => {
      const selected = await selectGoogle(signal);
      if (!selected || signal.aborted) return;
      const result = await continueWithGoogle(selected, signal);
      if (result.status === 'signedIn') await saveStagingSession(result.session, signal);
      return result;
    }, result => {
      if (result?.status === 'confirmationRequired') {
        setPassword('');
        setGooglePreview({ confirmation: result.confirmation, email: result.email });
      }
      if (result?.status === 'signedIn') applySession(result.session);
    }, googleFailed, false);
  }

  function confirmGoogle() {
    if (!googlePreview || active.current) return;
    void run(async signal => {
      const issued = await registerGoogleAccount({ confirmation: googlePreview.confirmation }, signal);
      await saveStagingSession(issued, signal);
      return issued;
    }, applySession, error => googleFailed(error, true));
  }

  function cancelGooglePreview() {
    cancel();
    setGooglePreview(undefined);
  }

  function submitForm() {
    if (active.current || (screen !== 'register' && remaining > 0)) return;
    if (screen === 'verifyEmail') return confirmEmail();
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
      void run(async signal => {
        const result = await login({ email: normalizedEmail, password }, signal);
        if (result.session) await saveStagingSession(result.session, signal);
        return result;
      }, result => {
        const { response, retryAfter, session: issued } = result;
        if (issued) {
          setLoginRetryByEmail(previous => {
            const next = { ...previous };
            delete next[normalizedEmail];
            return next;
          });
          applySession(issued);
        } else if (response.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 900) {
          const receivedAt = Date.now();
          setNow(receivedAt);
          setLoginRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + retryAfter * 1000 }));
        } else if (result.needsVerification) {
          verificationOrigin.current = 'login';
          navigate('verifyEmail');
        } else if (response.status === 403) {
          setFeedback({ kind: 'forbidden', message: 'Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.' });
        } else if (response.status === 401) {
          setInvalidField('password');
          setFeedback({ kind: 'credentials', message: 'Email hoặc mật khẩu không đúng.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả đăng nhập. Bạn có thể thử lại.' });
      });
      return;
    }
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (response.status === 202) {
        verificationOrigin.current = 'register';
        navigate('verifyEmail');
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
    suggestedDetail.current = undefined;
    resumePost.current = null;
    setMyPostTarget(undefined);
    setPostId(undefined);
    setClaimTarget(undefined);
    navigate('feed');
  }

  function backFromIdentity() {
    if (googlePreview) return cancelGooglePreview();
    if (screen === 'verifyEmail') return navigate(verificationOrigin.current);
    if (screen === 'login' && resumeDetail.current) {
      setPostId(resumeDetail.current);
      resumeDetail.current = undefined;
      navigate('detail');
      return;
    }
    openFeed();
  }

  useEffect(() => {
    if (resetFlow || (screen !== 'login' && screen !== 'register' && screen !== 'verifyEmail')) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      backFromIdentity();
      return true;
    });
    return () => subscription.remove();
  }, [screen, resetFlow, googlePreview]);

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
      if (!signal.aborted && (response.status === 204 || response.status === 401)) await clearStagingSession();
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
        <Text accessibilityRole="alert">Chưa mở được phiên đăng nhập trên thiết bị.</Text>
        <Button title="Thử lại" onPress={() => setStartup('loading')} />
      </>}
    </View>
  </MobileScreen>;

  if (resetFlow) return <PasswordResetFlow initialEmail={email} onClose={closePasswordReset} />;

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

  function renderTabs(selected: MainTab, refresh?: () => void) {
    return <MainTabs unreadMessages={Object.values(unreadMessages ?? {}).reduce((sum, count) => sum + count, 0)} selected={selected} pending={pending} onSelect={tab => {
      if (tab === selected) {
        refresh?.();
      } else if (tab === 'feed') {
        openFeed();
      } else if (!session) {
        navigate('login');
      } else if (tab === 'inbox') {
        openClaimChat({ screen: 'inbox' });
      } else {
        if (tab === 'postMenu') resumePost.current = null;
        navigate(tab);
      }
    }} />;
  }

  function renderScreen(screen: Exclude<Screen, 'search'>) {
    if (screen === 'feed') return feed({
      openRegistration: () => navigate('register'),
      openLogin: () => navigate('login'),
      openSearch: () => { setSearchOpen(true); navigate('search'); },
      openPost: id => {
        setPostId(id);
        navigate('detail');
      },
      renderTabs: refresh => renderTabs('feed', refresh),
      signedIn: Boolean(session),
      pending,
      message: feedback?.message,
    });

    if (screen === 'claimChat' && session && claimTarget) {
      const targetPostId = 'postId' in claimTarget ? claimTarget.postId : undefined;
      const claimKey = JSON.stringify([session.accountId, targetPostId]);
      return <ClaimChatFlow key={JSON.stringify([session.accessToken, claimTarget.screen, targetPostId])}
        session={session} target={claimTarget}
        unreadMessages={unreadMessages} inboxTabs={renderTabs('inbox')} onOpenMyClaims={() => openClaimChat({ screen: 'myClaims' })}
        initiallyUncertain={uncertainClaims.current.has(claimKey)}
        onUncertainChange={uncertain => {
          if (uncertain) uncertainClaims.current.add(claimKey);
          else uncertainClaims.current.delete(claimKey);
        }} onLogin={() => {
          resumeDetail.current = targetPostId;
          invalidateSession();
        }} onBack={() => {
          if (targetPostId) navigate('detail');
          else if (claimTarget.screen === 'myClaims') openClaimChat({ screen: 'inbox' });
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
      {renderTabs('postMenu')}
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

    function openSuggestedPost(foundId: string, lostId: string) {
      if (!session) return;
      suggestedDetail.current = { accountId: session.accountId, foundId };
      setMyPostTarget({ accountId: session.accountId, type: 'lost', postId: lostId,
        returnToProfile: screen === 'profile' || myPostTarget?.returnToProfile });
      setPostId(foundId);
      navigate('detail');
    }

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      initialEditQuestions={myPostTarget?.editQuestions} onOpenSuggestedPost={openSuggestedPost}
      onBack={() => {
        if (!myPostTarget || myPostTarget.returnToProfile) { setMyPostTarget(undefined); navigate('profile'); }
        else openFeed();
      }}
      onQuestionLogin={id => loginForQuestions(id, myPostTarget?.returnToProfile)}
      onLogin={() => loginForPosts('myPosts')} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed} onLogout={logout} logoutPending={pending} logoutMessage={feedback?.message}
      renderPosts={identity => <MyPostsFlow token={session.accessToken}
        profileHeader={identity} profileTabs={renderTabs('profile')} onBack={openFeed} onOpenSuggestedPost={openSuggestedPost}
        onLogin={() => loginForPosts('profile')} onQuestionLogin={id => loginForQuestions(id, true)} />}
      onLogin={invalidateSession} /> : null;
    if (screen === 'detail' && postId) {
      const access = claimAccess?.postId === postId && claimAccess.token === token ? claimAccess.kind : undefined;
      const mayRequestClaim = !session || access === 'claimant';
      const fromSuggestions = suggestedDetail.current?.foundId === postId
        && suggestedDetail.current.accountId === session?.accountId;
      const backToSuggestions = () => {
        suggestedDetail.current = undefined;
        setPostId(undefined);
        navigate('myPosts');
      };
      return <PostDetail key={JSON.stringify([postId, session?.accountId, token])} postId={postId}
        token={token}
        backLabel={fromSuggestions ? 'Quay lại bài mất' : searchOpen ? 'Quay lại kết quả' : undefined}
        onBack={fromSuggestions ? backToSuggestions : searchOpen ? returnToSearch : openFeed}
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
    if (screen === 'login' && googlePreview) return <IdentityLayout title="Đăng ký bằng Google" onBack={cancelGooglePreview}>
      <Text style={styles.prompt}>Tạo tài khoản Lost &amp; Found</Text>
      <Text style={identityStyles.body}>Email Google đã xác thực</Text>
      <Text style={identityStyles.address}>{googlePreview.email}</Text>
      <Button title={pending ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'} onPress={confirmGoogle} tone="primary" disabled={pending} />
      <Button title="Chọn tài khoản Google khác" onPress={() => { cancelGooglePreview(); startGoogle(); }} tone="plain" disabled={pending} />
    </IdentityLayout>;
    return <IdentityScreen screen={screen} email={email} password={password}
      code={code} pending={pending} invalidField={invalidField} feedback={feedback}
      remaining={screen === 'register' ? 0 : remaining} resendSeconds={resendSeconds}
      onBack={backFromIdentity} edit={edit} setCode={editCode} submitForm={submitForm}
      resend={resendCode} openPasswordReset={openPasswordReset}
      google={googleEnabled && screen === 'login' ? {
        onPress: startGoogle, waiting: googleWaiting, disabled: googleSeconds > 0,
        message: googleSeconds ? 'Thử Google lại sau ' + timeLeft(googleSeconds) + '.' : googleMessage,
      } : undefined} />;
  }
}

const styles = StyleSheet.create({
  prompt: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  hiddenSearch: { opacity: 0 },
  flex: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 18, paddingBottom: 32, gap: 16 },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, flexShrink: 1 },
  postChoices: { flex: 1, padding: 18, gap: 12 },
  postChoice: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: 23, padding: 14, gap: 12 },
  postChoicePressed: { backgroundColor: colors.soft },
  postChoiceIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  postChoiceText: { flex: 1, gap: 2 },
  postChoiceTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
});
