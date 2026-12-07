import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import AuthScreen from './features/auth/AuthScreen';
import { isAuthRoute, useAuthFlow, type AuthRoute } from './features/auth/useAuthFlow';
import type { PasswordSession } from './features/auth/identity-api.generated';
import Feed from './features/feed/Feed';
import PostDetail from './features/feed/PostDetail';
import ProfileFlow from './features/profile/ProfileFlow';
import MyPostsFlow from './features/posts/MyPostsFlow';
import PostMenu from './features/posts/PostMenu';
import FoundPostFlow from './features/posts/FoundPostFlow';
import FoundPostSearch from './features/feed/FoundPostSearch';
import LostPostFlow from './features/posts/LostPostFlow';

type Screen = AuthRoute | 'search' | 'feed' | 'detail' | 'profile' | 'myPosts' | 'postMenu' | 'foundPost' | 'lostPost';

export default function AppNavigator() {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [session, setSession] = useState<PasswordSession>();
  const [postId, setPostId] = useState<string>();
  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean; returnToProfile?: boolean }>();

  const setRoute = useCallback((next: Screen) => {
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, []);
  const auth = useAuthFlow(isAuthRoute(screen) ? screen : undefined, setRoute, onSignedIn);
  const { reset, pending, feedback } = auth;
  const navigate = useCallback((next: Screen) => {
    reset();
    setRoute(next);
  }, [reset, setRoute]);

  function onSignedIn(issued: PasswordSession) {
    setSession(issued);
    if (resumePost.current?.accountId !== issued.accountId) resumePost.current = null;
    if (myPostTarget?.accountId !== issued.accountId) setMyPostTarget(undefined);
    const next = resumePost.current?.screen ?? resumeMyPosts.current ?? (issued.role === 'admin' ? 'admin' : 'feed');
    resumeMyPosts.current = undefined;
    navigate(next);
  }

  useEffect(() => {
    if (!session?.expiresAt) return;
    const timer = setTimeout(() => {
      setSession(undefined);
      navigate('login');
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [navigate, session]);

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
    auth.signOut(session, () => {
      setSession(undefined);
      openFeed();
    });
  }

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
    if (screen === 'feed') return <Feed
      openRegistration={() => navigate('register')}
      openLogin={() => navigate('login')}
      openSearch={() => { setSearchOpen(true); navigate('search'); }}
      openPost={id => {
        setPostId(id);
        navigate('detail');
      }}
      openAdmin={session?.role === 'admin' ? () => navigate('admin') : undefined}
      openProfile={session ? () => navigate('profile') : undefined}
      openPostMenu={session ? () => { resumePost.current = null; navigate('postMenu'); } : undefined}
      signedIn={Boolean(session)}
      pending={pending}
      message={feedback?.message} />;

    if (screen === 'postMenu') return session ? <PostMenu onChoose={navigate} onBack={openFeed} /> : null;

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
    return <AuthScreen screen={screen} auth={auth} onNavigate={navigate} onBack={openFeed} onLogout={logout} />;
  }
}

const styles = StyleSheet.create({
  hiddenSearch: { opacity: 0 },
  flex: { flex: 1 },
});
