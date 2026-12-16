import type { UnreadMessages } from './message-read-state';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LocalSession } from '../identity/identity-api';
import ConversationScreen from './ConversationScreen';
import ClaimDetail, { type ClaimSelection } from './ClaimDetail';
import ClaimForm from './ClaimForm';
import SentClaimList from './SentClaimList';
import ClaimReviewList from './ClaimReviewList';
import ClaimInbox from './ClaimInbox';
import ClaimNotifications from './ClaimNotifications';

export type ClaimChatTarget =
  | { screen: 'claim' | 'review'; postId: string }
  | { screen: 'myClaims' }
  | { screen: 'inbox'; notifications?: boolean };

export default function ClaimChatFlow({ target, session, onBack, onLogin, initiallyUncertain, onUncertainChange, inboxTabs, onOpenMyClaims, onOpenSuggestions, unreadMessages }: {
  target: ClaimChatTarget; session: LocalSession; onBack: () => void; onLogin: () => void;
  unreadMessages?: UnreadMessages; inboxTabs?: ReactNode; onOpenMyClaims?: () => void;
  onOpenSuggestions: (lostPostId: string) => void;
  initiallyUncertain: boolean; onUncertainChange: (uncertain: boolean) => void;
}) {
  const [inMyClaims, setInMyClaims] = useState(false);
  const [selected, setSelected] = useState<ClaimSelection>();
  const [conversationId, setConversationId] = useState<string>();
  const [notifications, setNotifications] = useState(target.screen === 'inbox' && !!target.notifications);
  const token = session.accessToken;

  const conversation = conversationId && <ConversationScreen key={conversationId} conversationId={conversationId}
    session={session} onBack={() => setConversationId(undefined)} />;
  const showHistory = target.screen === 'myClaims' || inMyClaims;
  if (target.screen === 'claim' || target.screen === 'myClaims') {
    const formVisible = !showHistory;
    const historyVisible = showHistory && !selected && !conversationId;
    return <>
      {target.screen === 'claim' && <View style={formVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={formVisible ? 'auto' : 'none'} accessibilityElementsHidden={!formVisible}
        importantForAccessibility={formVisible ? 'auto' : 'no-hide-descendants'}>
        <ClaimForm active={formVisible} token={token} postId={target.postId} onBack={onBack} onLogin={onLogin}
          initiallyUncertain={initiallyUncertain} onUncertainChange={onUncertainChange}
          openMyClaims={() => setInMyClaims(true)} />
      </View>}
      {showHistory && <View style={historyVisible ? flowStyles.screen : flowStyles.hidden}
        pointerEvents={historyVisible ? 'auto' : 'none'} accessibilityElementsHidden={!historyVisible}
        importantForAccessibility={historyVisible ? 'auto' : 'no-hide-descendants'}>
        <SentClaimList active={historyVisible} token={token} select={setSelected} onLogin={onLogin}
          sourcePostId={target.screen === 'claim' ? target.postId : undefined}
          onBack={inMyClaims ? () => setInMyClaims(false) : onBack} />
      </View>}
      {selected && !conversationId && <ClaimDetail key={selected.claimId} {...selected} token={token}
        open={setConversationId} onLogin={onLogin} onBack={() => setSelected(undefined)} />}
      {conversation}
    </>;
  }

  if (conversation) return conversation;
  if (selected) return <ClaimDetail key={selected.claimId} {...selected} token={token} open={setConversationId}
    onBack={() => setSelected(undefined)} onLogin={onLogin} />;
  if (target.screen === 'inbox') return notifications
    ? <ClaimNotifications token={token} accountId={session.accountId} tabs={inboxTabs} onBack={() => setNotifications(false)} onLogin={onLogin} selectClaim={setSelected} openSuggestions={onOpenSuggestions} />
    : <ClaimInbox key={token} token={token} accountId={session.accountId} unreadMessages={unreadMessages} onBack={onBack} open={setConversationId}
        openNotifications={() => setNotifications(true)} tabs={inboxTabs} onOpenMyClaims={onOpenMyClaims} />;
  return target.screen === 'review' ? <ClaimReviewList token={token} postId={target.postId}
    select={setSelected} onBack={onBack} /> : null;
}

const flowStyles = StyleSheet.create({
  screen: { flex: 1 },
  hidden: { ...StyleSheet.absoluteFill, opacity: 0 },
});
