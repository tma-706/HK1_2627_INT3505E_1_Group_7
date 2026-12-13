import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import { readWithTimeout } from '../../shared/api/read-with-timeout';
import { listMatchSuggestions, MyPostsError, type MatchSuggestions } from './my-posts-api';

type Result = { data: MatchSuggestions } | { status?: number };
const evidence = { weak: 'Thấp', moderate: 'Vừa', strong: 'Cao' } as const;

export default function MatchSuggestionsPanel({ token, postId, onOpen, onLogin }: {
  token: string; postId: string; onOpen: (id: string) => void; onLogin: () => void;
}) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => readWithTimeout<Result>(async signal => {
    try {
      return { data: await listMatchSuggestions(token, postId, signal) };
    } catch (error) {
      if (error instanceof MyPostsError) return { status: error.status };
      throw error;
    }
  }, setResult, () => setResult({}), 25_000), [token, postId, attempt]);

  const suggestions = result && 'data' in result ? result.data : undefined;
  useEffect(() => {
    if (suggestions?.state !== 'processing') return;
    const timer = setTimeout(() => setAttempt(value => value + 1), 4000);
    return () => clearTimeout(timer);
  }, [suggestions]);

  function retry() {
    setResult(undefined);
    setAttempt(value => value + 1);
  }

  return <View style={styles.panel}>
    <Text accessibilityRole="header" style={styles.title}>Bài nhặt gợi ý</Text>
    {!result && <ActivityIndicator accessibilityLabel="Đang tải gợi ý" color={colors.accent} />}
    {result && 'status' in result && result.status === 401 && <Button title="Đăng nhập để xem gợi ý" onPress={onLogin} />}
    {result && !suggestions && (!('status' in result) || result.status !== 401) && <>
      <Text>Chưa tải được gợi ý.</Text>
      <Button title="Thử lại" onPress={retry} />
    </>}
    {suggestions?.state === 'disabled' && <Text>Gợi ý chưa khả dụng cho loại đồ này.</Text>}
    {suggestions?.state === 'processing' && <Text>Đang đối sánh giấy tờ.</Text>}
    {suggestions?.state === 'failed' && <Text>Chưa xử lý được đối sánh giấy tờ.</Text>}
    {suggestions?.state === 'insufficientData' && <Text>Chưa đủ thông tin giấy tờ để đối sánh.</Text>}
    {suggestions?.state === 'ready' && (suggestions.items.length === 0
      ? <Text>Chưa tìm thấy bài nhặt phù hợp.</Text>
      : suggestions.items.map(item => <View style={styles.item} key={item.postId}>
        <Button title={item.title} onPress={() => onOpen(item.postId)} />
        <Text style={styles.detail}>{'evidenceLevel' in item
          ? `Mức bằng chứng ${evidence[item.evidenceLevel].toLowerCase()}`
          : `Tương đồng ${item.score.toLocaleString('vi-VN', { maximumFractionDigits: 3 })}`}</Text>
      </View>))}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 10, paddingVertical: 12 },
  title: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  item: { gap: 4 },
  detail: { color: colors.muted },
});
