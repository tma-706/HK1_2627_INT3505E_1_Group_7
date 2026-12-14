import MainTabs, { type MainTab } from '../shared/ui/MainTabs';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../shared/ui/MobileUI';
import IdentityFlow from '../features/identity/IdentityFlow';
import type { IdentityScreenName } from '../features/identity/IdentityScreen';
import type { LocalSession } from '../features/identity/identity-api';
import { useIdentityFlow } from '../features/identity/use-identity-flow';
import { useIdentitySession, useSessionExpiry } from '../features/identity/use-identity-session';
import type { FeedActions } from '../features/discovery/Feed';
import ClaimChatFlow, { type ClaimChatTarget } from '../features/claims/ClaimChatFlow';
import PostDetail from '../features/discovery/PostDetail';
import ProfileFlow from '../features/profile/ProfileFlow';
import MyPostsFlow from '../features/posts/MyPostsFlow';
import { useSuggestionRemovals } from '../features/matching/use-suggestion-removals';
import { useUnreadMessages } from '../features/claims/use-unread-messages';
import { usePostClaimAccess } from '../features/discovery/use-post-claim-access';
import FoundPostFlow from '../features/posts/FoundPostFlow';
import FoundPostSearch from '../features/discovery/FoundPostSearch';
import LostPostFlow from '../features/posts/LostPostFlow';

type Screen = IdentityScreenName | 'search' | 'feed' | 'detail' | 'profile' | 'myPosts'
  | 'postMenu' | 'foundPost' | 'lostPost' | 'claimChat';

export default function AppRouter({ feed }: { feed: (actions: FeedActions) => ReactNode }) {
  const [screen, setScreen] = useState<Screen>('feed');
  const [searchOpen, setSearchOpen] = useState(false);
  const { session, setSession, dropSession, startup, retryStartup } = useIdentitySession();
  const token = session?.accessToken;
  const unreadMessages = useUnreadMessages(session?.accountId, token);
  const { revision: foundFeedRevision, ...dismissalActions } = useSuggestionRemovals(token);
  const [postId, setPostId] = useState<string>();
  const [claimTarget, setClaimTarget] = useState<ClaimChatTarget>();
  const uncertainClaims = useRef(new Set<string>());
  const resumeMyPosts = useRef<'myPosts' | 'profile' | undefined>(undefined);
  const resumeDetail = useRef<string | undefined>(undefined);
  const suggestedDetail = useRef<{ accountId: string; foundId: string } | undefined>(undefined);
  const resumePost = useRef<{ accountId: string; screen: 'foundPost' | 'lostPost'; draftId?: string; editQuestions?: boolean } | null>(null);
  const [myPostTarget, setMyPostTarget] = useState<{ accountId: string; type: 'found' | 'lost'; postId?: string; editQuestions?: boolean; returnToProfile?: boolean; fromNotification?: boolean }>();

  const openScreen = useCallback((next: Screen) => {
    if (next === 'feed') setSearchOpen(false);
    setScreen(next);
  }, []);

  const signedIn = useCallback((issued: LocalSession) => {
    setSession(issued);
    if (resumePost.current?.accountId !== issued.accountId) resumePost.current = null;
    setMyPostTarget(current => current?.accountId === issued.accountId ? current : undefined);
    const detail = resumeDetail.current;
    const next = resumePost.current?.screen ?? resumeMyPosts.current ?? (detail ? 'detail' : 'feed');
    resumeMyPosts.current = undefined;
    resumeDetail.current = undefined;
    if (next === 'detail') setPostId(detail);
    openScreen(next);
  }, [openScreen, setSession]);

  const identityScreen = screen === 'login' || screen === 'register' || screen === 'verifyEmail' ? screen : undefined;
  const identity = useIdentityFlow({ screen: identityScreen, onNavigate: openScreen, onSignedIn: signedIn });
  const { pending, feedback, resetForNavigation } = identity;
  const navigate = useCallback((next: Screen) => {
    resetForNavigation();
    openScreen(next);
  }, [openScreen, resetForNavigation]);

  const invalidateSession = useCallback(() => {
    dropSession();
    setClaimTarget(undefined);
    navigate('login');
  }, [dropSession, navigate]);

  const sessionExpired = useCallback(() => {
    if (screen === 'claimChat' && claimTarget && 'postId' in claimTarget) resumeDetail.current = claimTarget.postId;
    invalidateSession();
  }, [claimTarget, invalidateSession, screen]);
  useSessionExpiry(session?.expiresAt, sessionExpired);

  const { access: claimAccess, retry: retryClaimAccess } =
    usePostClaimAccess(screen === 'detail' ? postId : undefined, token, invalidateSession);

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
    if (screen === 'login' && resumeDetail.current) {
      setPostId(resumeDetail.current);
      resumeDetail.current = undefined;
      navigate('detail');
      return;
    }
    openFeed();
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

  if (startup !== 'ready') return <MobileScreen>
    <View style={styles.content}>
      {startup === 'loading' ? <ActivityIndicator accessibilityLabel="Đang mở ứng dụng" /> : <>
        <Text accessibilityRole="alert">Chưa mở được phiên đăng nhập trên thiết bị.</Text>
        <Button title="Thử lại" onPress={retryStartup} />
      </>}
    </View>
  </MobileScreen>;

  if (identity.resetFlow) return <IdentityFlow screen="login" flow={identity} onBack={backFromIdentity} />;

  return <View style={styles.flex}>
    {searchOpen && <View style={[StyleSheet.absoluteFill, screen !== 'search' && styles.hiddenSearch]}
      pointerEvents={screen === 'search' ? 'auto' : 'none'}
      accessibilityElementsHidden={screen !== 'search'}
      importantForAccessibility={screen === 'search' ? 'auto' : 'no-hide-descendants'}>
      <FoundPostSearch token={token} feedRevision={foundFeedRevision} visible={screen === 'search'} onBack={openFeed} onOpenPost={id => {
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
      token,
      pending,
      message: feedback?.message,
    });

    if (screen === 'claimChat' && session && claimTarget) {
      const targetPostId = 'postId' in claimTarget ? claimTarget.postId : undefined;
      const claimKey = JSON.stringify([session.accountId, targetPostId]);
      return <ClaimChatFlow key={JSON.stringify([session.accessToken, claimTarget.screen, targetPostId])}
        session={session} target={claimTarget}
        unreadMessages={unreadMessages} inboxTabs={renderTabs('inbox')} onOpenMyClaims={() => openClaimChat({ screen: 'myClaims' })}
        onOpenSuggestions={lostPostId => {
          setMyPostTarget({ accountId: session.accountId, type: 'lost', postId: lostPostId, fromNotification: true });
          navigate('myPosts');
        }}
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
        returnToProfile: screen === 'profile' || myPostTarget?.returnToProfile, fromNotification: myPostTarget?.fromNotification });
      setPostId(foundId);
      navigate('detail');
    }

    if (screen === 'myPosts') return session ? <MyPostsFlow key={session.accessToken} token={session.accessToken} {...dismissalActions}
      initialType={myPostTarget?.type} initialPostId={myPostTarget?.postId}
      focusSuggestions={myPostTarget?.fromNotification} initialEditQuestions={myPostTarget?.editQuestions} onOpenSuggestedPost={openSuggestedPost}
      onBack={() => {
        if (myPostTarget?.fromNotification) {
          setMyPostTarget(undefined);
          openClaimChat({ screen: 'inbox', notifications: true });
        } else if (!myPostTarget || myPostTarget.returnToProfile) { setMyPostTarget(undefined); navigate('profile'); }
        else openFeed();
      }}
      onQuestionLogin={id => loginForQuestions(id, myPostTarget?.returnToProfile)}
      onLogin={() => loginForPosts('myPosts')} /> : null;

    if (screen === 'profile') return session ? <ProfileFlow key={session.accessToken} token={session.accessToken}
      onBack={openFeed} onLogout={() => identity.logout(session.accessToken, () => {
        setSession(undefined);
        openFeed();
      })} logoutPending={pending} logoutMessage={feedback?.message}
      renderPosts={identity => <MyPostsFlow token={session.accessToken} {...dismissalActions}
        profileHeader={identity} profileTabs={renderTabs('profile')} onBack={openFeed} onOpenSuggestedPost={openSuggestedPost}
        onLogin={() => loginForPosts('profile')} onQuestionLogin={id => loginForQuestions(id, true)} />}
      onLogin={invalidateSession} /> : null;
    if (screen === 'detail' && postId) {
      const access = claimAccess;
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
        claimAccessError={access === 'error' ? retryClaimAccess : undefined} />;
    }
    if (screen === 'detail') return null;
    return <IdentityFlow screen={screen} flow={identity} onBack={backFromIdentity} />;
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
