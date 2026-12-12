import { loadUnreadMessages, subscribeMessageReads, type CachedCount, type UnreadMessages } from '../features/claims/message-read-state';
import MainTabs, { type MainTab } from '../shared/ui/MainTabs';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, AppState, BackHandler, Linking, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../shared/ui/MobileUI';
import {
  emailVerificationToken, login, passwordResetLink, register, requestPasswordReset, requestVerificationEmail, resetPassword, revoke,
  verifyAccountEmail, type LocalSession,
} from '../features/identity/identity-api';
import IdentityScreen, { type Feedback, type IdentityField, type IdentityScreenName } from '../features/identity/IdentityScreen';
import { clearStagingSession, restoreStagingSession, saveStagingSession } from '../features/identity/staging-session';
import { getMyPost, MyPostsError } from '../features/posts/my-posts-api';
import type { FeedActions } from '../features/discovery/Feed';
import { gatewayReadTimeoutMs } from '../shared/api/gateway';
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
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const verificationToken = useRef<string>(undefined);
  const resetToken = useRef<string>(undefined);
  const [incomingReset, setIncomingReset] = useState<{ token?: string }>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [verificationLink, setVerificationLink] = useState('');
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<IdentityField>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [resetRetryByEmail, setResetRetryByEmail] = useState<Record<string, number>>({});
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
  const remaining = Math.max(0, Math.ceil(((loginRetryByEmail[normalizedEmail] ?? 0) - now) / 1000));
  const resetEmailScreen = screen === 'resetRequest' || screen === 'resetCheckEmail';
  const resetRemaining = Math.max(0, Math.ceil(((resetRetryByEmail[normalizedEmail] ?? 0) - now) / 1000));

  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumeDetail = useRef<string | undefined>(undefined);
  const suggestionSource = useRef<{ accountId: string; lostPostId: string; returnToProfile: boolean }>(undefined);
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
    setPasswordConfirmation('');
    setNow(Date.now());
    if (next === 'feed') setSearchOpen(false);
    if (next !== 'verifyEmail') {
      verificationToken.current = undefined;
      setVerificationLink('');
    }
    if (next !== 'resetPassword' && next !== 'resetSignOut') resetToken.current = undefined;
    setScreen(next);
  }, [cancel]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void,
    failureMessage = 'Chưa nhận được kết quả. Vui lòng thử lại.') => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), gatewayReadTimeoutMs);
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch {
      if (active.current === controller) {
        setFeedback({ kind: 'retry', message: failureMessage });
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
  const resetCooling = resetEmailScreen && resetRemaining > 0;
  useEffect(() => {
    if (!cooling && !resetCooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling, resetCooling]);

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
    let listening = true;
    let receivedLink = false;
    const openIdentityLink = (url: string | null | undefined) => {
      if (!listening || !url) return;
      const resetLink = passwordResetLink(url);
      if (resetLink) {
        receivedLink = true;
        setIncomingReset(resetLink);
        return;
      }
      const token = emailVerificationToken(url);
      if (!token || token === verificationToken.current) return;
      receivedLink = true;
      navigate('verifyEmail');
      verificationToken.current = token;
      confirmEmail();
    };
    const sub = Linking.addEventListener('url', ({ url }) => openIdentityLink(url));
    void Linking.getInitialURL().then(url => {
      if (!receivedLink) openIdentityLink(url);
    }).catch(() => undefined);
    return () => {
      listening = false;
      sub.remove();
    };
  }, [confirmEmail, navigate]);

  useEffect(() => {
    if (startup !== 'ready' || !incomingReset) return;
    setIncomingReset(undefined);
    const { token } = incomingReset;
    if (token && token === resetToken.current) return;
    navigate(session ? 'resetSignOut' : token ? 'resetPassword' : 'resetInvalidLink');
    resetToken.current = token;
  }, [incomingReset, navigate, session, startup]);

  const invalidateSession = useCallback(() => {
    void clearStagingSession().catch(() => undefined);
    setSession(undefined);
    setClaimTarget(undefined);
    navigate('login');
  }, [navigate]);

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

  function edit(field: IdentityField, value: string) {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    if (field === 'email') {
      setEmail(value);
      setNow(Date.now());
    } else if (field === 'password') setPassword(value);
    else setPasswordConfirmation(value);
  }

  function submitNewPassword() {
    const token = resetToken.current;
    if (!token) { navigate('resetInvalidLink'); return; }
    const length = [...password].length;
    if (length < 15 || length > 128) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Mật khẩu cần có từ 15 đến 128 ký tự.' });
      return;
    }
    if (password !== passwordConfirmation) {
      setInvalidField('passwordConfirmation');
      setFeedback({ kind: 'invalid', message: 'Mật khẩu xác nhận chưa khớp.' });
      return;
    }
    setInvalidField(undefined);
    const uncertain = 'Chưa xác nhận được kết quả. Bạn có thể thử lại hoặc đăng nhập để kiểm tra mật khẩu mới.';
    void run(signal => resetPassword({ token, newPassword: password }, signal), response => {
      if (response.status === 204) navigate('resetSuccess');
      else if (response.status === 410) navigate('resetExpiredLink');
      else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Chưa thể đặt lại mật khẩu. Kiểm tra mật khẩu mới hoặc yêu cầu liên kết mới.' });
      } else setFeedback({ kind: 'retry', message: uncertain });
    }, uncertain);
  }

  function submitForm(earlyLoginRetry = false) {
    if (active.current || resetCooling || (cooling && !earlyLoginRetry)) return;
    if (screen === 'resetPassword') { submitNewPassword(); return; }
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
    if (resetEmailScreen) {
      const tryAgain = 'Chưa nhận được kết quả gửi. Vui lòng thử lại.';
      void run(signal => requestPasswordReset({ email: normalizedEmail }, signal), response => {
        if (response.status === 202) navigate('resetCheckEmail');
        else if (response.status === 429) {
          const seconds = Number(response.headers.get('Retry-After'));
          if (Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 900) {
            const receivedAt = Date.now();
            setNow(receivedAt);
            setResetRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + seconds * 1000 }));
          } else setFeedback({ kind: 'retry', message: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra địa chỉ email đã nhập.' });
        } else setFeedback({ kind: 'retry', message: tryAgain });
      }, tryAgain);
      return;
    }
    if (screen === 'login') {
      void run(async signal => {
        const result = await login({ email: normalizedEmail, password }, signal);
        if (result.session) await saveStagingSession(result.session, signal);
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
          if (suggestionSource.current?.accountId !== issued.accountId) suggestionSource.current = undefined;
          const detail = resumeDetail.current;
          const next = resumePost.current?.screen ?? resumeMyPosts.current
            ?? (detail ? 'detail' : 'feed');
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
      if (response.status === 202) {
        navigate('checkEmail');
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
    suggestionSource.current = undefined;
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

  function openPublicPost(id: string) {
    suggestionSource.current = undefined;
    setPostId(id);
    navigate('detail');
  }

  function openSuggestedPost(foundPostId: string, lostPostId: string, returnToProfile = false) {
    if (!session) return;
    suggestionSource.current = { accountId: session.accountId, lostPostId, returnToProfile };
    setPostId(foundPostId);
    navigate('detail');
  }

  useEffect(() => {
    if (screen !== 'postMenu') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      openFeed();
      return true;
    });
    return () => back.remove();
  });

  const resetScreen = screen.startsWith('reset');
  function leaveReset() {
    if (session) openFeed();
    else navigate('login');
  }

  useEffect(() => {
    if (!resetScreen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { leaveReset(); return true; });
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
        if (screen === 'resetSignOut') navigate(resetToken.current ? 'resetPassword' : 'resetInvalidLink');
        else openFeed();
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

  return <View style={styles.flex}>
    {searchOpen && <View style={[StyleSheet.absoluteFill, screen !== 'search' && styles.hiddenSearch]}
      pointerEvents={screen === 'search' ? 'auto' : 'none'}
      accessibilityElementsHidden={screen !== 'search'}
      importantForAccessibility={screen === 'search' ? 'auto' : 'no-hide-descendants'}>
      <FoundPostSearch visible={screen === 'search'} onBack={openFeed} onOpenPost={openPublicPost} />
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
      openPost: openPublicPost,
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

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      initialEditQuestions={myPostTarget?.editQuestions}
      onBack={() => {
        if (!myPostTarget || myPostTarget.returnToProfile) { setMyPostTarget(undefined); navigate('profile'); }
        else openFeed();
      }}
      onQuestionLogin={id => loginForQuestions(id, myPostTarget?.returnToProfile)}
      onOpenSuggestedPost={(foundId, lostId) => openSuggestedPost(foundId, lostId, myPostTarget?.returnToProfile)}
      onLogin={() => loginForPosts('myPosts')} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed} onLogout={logout} logoutPending={pending} logoutMessage={feedback?.message}
      renderPosts={identity => <MyPostsFlow token={session.accessToken}
        profileHeader={identity} profileTabs={renderTabs('profile')} onBack={openFeed}
        onOpenSuggestedPost={(foundId, lostId) => openSuggestedPost(foundId, lostId, true)}
        onLogin={() => loginForPosts('profile')} onQuestionLogin={id => loginForQuestions(id, true)} />}
      onLogin={invalidateSession} /> : null;
    if (screen === 'detail' && postId) {
      const access = claimAccess?.postId === postId && claimAccess.token === token ? claimAccess.kind : undefined;
      const mayRequestClaim = !session || access === 'claimant';
      const source = suggestionSource.current;
      const returnToLost = source && source.accountId === session?.accountId ? () => {
        suggestionSource.current = undefined;
        setMyPostTarget({ accountId: source.accountId, type: 'lost', postId: source.lostPostId,
          returnToProfile: source.returnToProfile });
        setPostId(undefined);
        navigate('myPosts');
      } : undefined;
      return <PostDetail key={JSON.stringify([postId, session?.accountId, token])} postId={postId}
        token={token}
        backLabel={returnToLost ? 'Quay lại bài mất' : searchOpen ? 'Quay lại kết quả' : undefined}
        onBack={returnToLost ?? (searchOpen ? returnToSearch : openFeed)}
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
    return <IdentityScreen screen={screen} email={email} password={password} passwordConfirmation={passwordConfirmation}
      verificationLink={verificationLink} pending={pending} invalidField={invalidField}
      feedback={feedback} remaining={remaining} resetRemaining={resetRemaining}
      onBack={resetScreen ? leaveReset : openFeed} backLabel={resetScreen && !session ? 'Về đăng nhập' : undefined} navigate={navigate}
      edit={edit} setVerificationLink={setVerificationLink} submitForm={submitForm}
      confirmEmail={confirmEmail} logout={logout} />;
  }
}

const styles = StyleSheet.create({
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
