import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../shared/ui/MobileUI';
import type { ClaimSummary } from './claim-chat-api';
import { claimStatusLabel, styles } from './ClaimChatUI';
import { ConversationPhoto } from './ConversationDesign';
import { useConversationItem } from './ConversationItem';

const sentTime = new Intl.DateTimeFormat('vi-VN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export default function ClaimSummaryCard({ item, token, fallback = 'Bài nhận đồ' }: {
  item: ClaimSummary; token: string; fallback?: string;
}) {
  const post = useConversationItem(item.postId, token);
  const parts = sentTime.formatToParts(new Date(item.createdAt));
  const field = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return <View style={cardStyles.summary}>
    <ConversationPhoto uri={post?.photoUrl} size={60} />
    <View style={cardStyles.copy}>
      <Text style={styles.heading}>{post?.title ?? fallback}</Text>
      <Text style={styles.muted}>Gửi {field('day')}/{field('month')} lúc {field('hour')}:{field('minute')}</Text>
      <Text style={cardStyles.badge}>{item.status === 'pending' ? 'Chờ người đăng duyệt' : claimStatusLabel[item.status]}</Text>
    </View>
  </View>;
}

const cardStyles = StyleSheet.create({
  summary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, gap: 4 },
  badge: { alignSelf: 'flex-start', color: colors.accent, backgroundColor: colors.soft,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
});
