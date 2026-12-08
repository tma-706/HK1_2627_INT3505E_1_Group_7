import { useAndroidPush } from './features/push/useAndroidPush';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, Text, View } from 'react-native';
import { Button, Screen as MobileScreen } from './shared/MobileUI';
import { type LocalSession } from './features/auth/identity-api';
import { gateway, gatewayFetch, gatewayReadTimeoutMs } from './api/gateway';
import { clearStagingSession, restoreStagingSession } from './features/auth/staging-session';
import AuthScreen from './features/auth/AuthScreen';
import { useAuthFlow, type AuthRoute } from './features/auth/useAuthFlow';
import MainTabs, { type MainTab } from './shared/MainTabs';
import Feed from './features/feed/Feed';
import PostMenu from './features/posts/PostMenu';
import { getMyPost, MyPostsError, type MyPost } from './features/posts/my-posts-api';
import { readWithTimeout } from './features/feed/post-detail-requests';
import ClaimChatFlow, { type ClaimChatTarget } from './features/claims/ClaimChatFlow';
import PostDetail from './features/feed/PostDetail';
import ProfileFlow from './features/profile/ProfileFlow';
import MyPostsFlow from './features/posts/MyPostsFlow';
import FoundPostFlow from './features/posts/FoundPostFlow';
import FoundPostSearch from './features/feed/FoundPostSearch';
import LostPostFlow from './features/posts/LostPostFlow';

type Screen = AuthRoute | 'search' | 'feed' | 'detail' | 'profile' | 'myPosts' | 'postMenu' | 'foundPost' | 'lostPost' | 'claimChat';

const pushGateway = { gateway, gatewayFetch };

export default function AppNavigator() {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [session, setSession] = useState<LocalSession>();
  const [startup, setStartup] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [postId, setPostId] = useState<string>();
  const [claimTarget, setClaimTarget] = useState<ClaimChatTarget>();
  const conversationOpen = useRef(false);
  const onConversationVisibilityChange = useCallback((open: boolean) => {
    conversationOpen.current = open;
  }, []);
  const uncertainClaims = useRef(new Set<string>());
  const [claimAccess, setClaimAccess] = useState<{ postId: string; token: string; kind: 'owner' | 'claimant' | 'error' }>();
  const [accessAttempt, setAccessAttempt] = useState(0);
  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumeDetail = useRef<string | undefined>(undefined);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean; returnToProfile?: boolean }>();

  const setRoute = useCallback((next: Screen) => {
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, []);
  const auth = useAuthFlow(screen, setRoute, onSignedIn);
  const { feedback, pending, reset } = auth;
  const navigate = useCallback((next: Screen) => {
    reset(next);
    setRoute(next);
  }, [reset, setRoute]);

  function onSignedIn(issued: LocalSession) {
    setSession(issued);
    if (resumePost.current?.accountId !== issued.accountId) resumePost.current = null;
    if (myPostTarget?.accountId !== issued.accountId) setMyPostTarget(undefined);
    const detail = resumeDetail.current;
    const next = resumePost.current?.screen ?? resumeMyPosts.current
      ?? (detail ? 'detail' : issued.role === 'admin' ? 'admin' : 'feed');
    resumeMyPosts.current = undefined;
    resumeDetail.current = undefined;
    if (next === 'detail') setPostId(detail);
    navigate(next);
  }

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

  const invalidateSession = useCallback(() => {
    void clearStagingSession().catch(() => undefined);
    setSession(undefined);
    setClaimTarget(undefined);
    navigate('login');
  }, [navigate]);

  useEffect(() => {
    if (!session?.expiresAt) return;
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
  const openActivity = useCallback((activity: Extract<ClaimChatTarget, { screen: 'activity' }>['activity']) => {
    setClaimTarget({ screen: 'activity', activity });
    navigate('claimChat');
  }, [navigate]);
  useAndroidPush(pushGateway, token, conversationOpen, openActivity);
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
    auth.signOut(session, () => {
      setSession(undefined);
      openFeed();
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
      <FoundPostSearch visible={screen === 'search'} onBack={openFeed} onOpenPost={id => {
        setPostId(id);
        navigate('detail');
      }} />
    </View>}
    {screen !== 'search' && renderScreen(screen)}
  </View>;

  function renderTabs(selected: MainTab, refresh?: () => void) {
    return <MainTabs selected={selected} pending={pending} onSelect={tab => {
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
    if (screen === 'feed') return <Feed key={token} {...{
      openRegistration: () => navigate('register'),
      openLogin: () => navigate('login'),
      openSearch: () => { setSearchOpen(true); navigate('search'); },
      openPost: id => {
        setPostId(id);
        navigate('detail');
      },
      openAdmin: session?.role === 'admin' ? () => navigate('admin') : undefined,
      renderTabs: refresh => renderTabs('feed', refresh),
      accessToken: token,
      pending,
      message: feedback?.message,
    }} />;

    if (screen === 'claimChat' && session && claimTarget) {
      const targetPostId = 'postId' in claimTarget ? claimTarget.postId : undefined;
      const claimKey = JSON.stringify([session.accountId, targetPostId]);
      return <ClaimChatFlow key={JSON.stringify([session.accessToken, claimTarget.screen, targetPostId, claimTarget.screen === 'activity' && claimTarget.activity.resourceId])}
        session={session} target={claimTarget} initiallyUncertain={uncertainClaims.current.has(claimKey)}
        inboxTabs={claimTarget.screen === 'inbox' || claimTarget.screen === 'activity' ? renderTabs('inbox') : undefined}
        onConversationVisibilityChange={onConversationVisibilityChange}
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

    if (screen === 'postMenu') return session ? <PostMenu onChoose={navigate} onBack={openFeed} tabs={renderTabs('postMenu')} /> : null;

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

    function renderClaimReview(post: MyPost, header: ReactNode, onBack: () => void, initialConversationId?: string) {
      if (!session) return null;
      return <ClaimChatFlow key={post.postId} session={session} target={{ screen: 'review', postId: post.postId,
        kind: post.type, activeConversationId: post.returnActions?.activeConversationId, initialConversationId }}
        reviewHeader={header} onBack={onBack} onLogin={() => loginForPosts(screen === 'profile' ? 'profile' : 'myPosts')}
        initiallyUncertain={false} onUncertainChange={() => {}}
        onConversationVisibilityChange={onConversationVisibilityChange} />;
    }

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      initialEditQuestions={myPostTarget?.editQuestions} renderClaimReview={renderClaimReview}
      onBack={() => {
        if (!myPostTarget || myPostTarget.returnToProfile) { setMyPostTarget(undefined); navigate('profile'); }
        else openFeed();
      }}
      onQuestionLogin={id => loginForQuestions(id, myPostTarget?.returnToProfile)}
      onLogin={() => loginForPosts('myPosts')} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed} onLogout={logout} logoutPending={pending} logoutMessage={feedback?.message}
      tabs={renderTabs('profile')}
      renderPosts={(identity, tabs) => <MyPostsFlow token={session.accessToken}
        profileHeader={identity} profileTabs={tabs} onBack={openFeed} renderClaimReview={renderClaimReview}
        onLogin={() => loginForPosts('profile')} onQuestionLogin={id => loginForQuestions(id, true)} />}
      onLogin={invalidateSession} /> : null;
    if (screen === 'detail' && postId) {
      const access = claimAccess?.postId === postId && claimAccess.token === token ? claimAccess.kind : undefined;
      const mayRequestClaim = !session || access === 'claimant';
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
        claimAccessError={access === 'error' ? () => setAccessAttempt(current => current + 1) : undefined} />;
    }
    if (screen === 'detail') return null;
    return <AuthScreen screen={screen} auth={auth} onNavigate={navigate} onBack={openFeed} onLogout={logout} />;
  }
}

const styles = StyleSheet.create({
  hiddenSearch: { opacity: 0 },
  flex: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 18, paddingBottom: 32, gap: 16 },
});
