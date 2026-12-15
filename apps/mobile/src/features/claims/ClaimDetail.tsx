import { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button } from '../../shared/ui/MobileUI';
import { decideClaim, getClaim, getConversationVerification, getVerificationQuestions } from './claim-chat-api';
import { claimStatusLabel, deniedStatus, displayTime, Page, ReadStatus, requestError, styles } from './ClaimChatUI';
import { useRead, useWrite } from './use-claim-request';
import ClaimSummaryCard from './ClaimSummaryCard';

export type ClaimSelection = { postId: string; claimId: string; review: boolean };

export default function ClaimDetail({ token, postId, claimId, review, open, onBack, onLogin }: ClaimSelection & {
  token: string; open: (id: string) => void; onBack: () => void; onLogin: () => void;
}) {
  const read = useCallback(async (signal: AbortSignal) => {
    const claim = await getClaim(token, postId, claimId, signal);
    const needsQuestions = claim.answers.some(answer => !answer.questionText);
    const questions = !needsQuestions ? [] : await (review
      ? getVerificationQuestions(token, postId, true, signal).then(result => result.questions)
      : claim.conversationId
        ? getConversationVerification(token, claim.conversationId, signal)
          .then(result => result.pairs.map(pair => ({ questionId: pair.questionId, text: pair.questionText })))
        : Promise.resolve([])
    ).catch(error => {
      if (signal.aborted || (review && deniedStatus(error))) throw error;
      return [];
    });
    return { claim, questions };
  }, [token, postId, claimId, review]);
  const data = useRead(read);
  const request = useWrite();
  const [notice, setNotice] = useState('');
  const current = data.value;
  const claim = current?.claim;

  function refresh() {
    if (data.loading || request.pending) return;
    setNotice('');
    data.refresh();
  }

  function confirm(decision: 'approve' | 'reject') {
    const approves = decision === 'approve';
    const title = approves ? 'Chấp nhận yêu cầu?' : 'Từ chối yêu cầu?';
    const detail = approves ? 'Bài sẽ ngừng nhận yêu cầu và hai bạn có thể trò chuyện.' : 'Yêu cầu này sẽ kết thúc.';
    Alert.alert(title, detail, [
      { text: 'Quay lại', style: 'cancel' },
      { text: approves ? 'Chấp nhận' : 'Từ chối', onPress: () => {
        setNotice('');
        request.write(signal => decideClaim(token, postId, claimId, { decision }, signal), result => {
          data.replace({ claim: result, questions: current?.questions ?? [] });
        }, error => {
          data.clear();
          setNotice(requestError(error, 'Chưa xác nhận được kết quả. Hãy kiểm tra trạng thái yêu cầu.'));
          data.refresh();
        });
      } },
    ]);
  }

  return <Page title="Chi tiết yêu cầu" onBack={onBack}
    refresh={deniedStatus(data.error) ? undefined
      : { pending: data.loading && (!review || Boolean(claim)), disabled: request.pending, run: refresh }}>
    <ReadStatus {...data} loading={data.loading && (!review || !claim)} refresh={refresh} retryButton={false}
      fallback="Chưa tải được yêu cầu. Vuốt xuống để thử lại." />
    {deniedStatus(data.error) === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!!notice && <Text accessibilityRole="alert" style={styles.error}>{notice}</Text>}
    {claim && (review || !data.loading) && <>
      <View style={styles.card}>
        {review ? <>
          <Text style={styles.heading}>{claimStatusLabel[claim.status]}</Text>
          <Text style={styles.muted}>Gửi lúc {displayTime(claim.createdAt, 'short')}</Text>
        </> : <ClaimSummaryCard item={claim} token={token} />}
      </View>
      {!review && <Text accessibilityRole="header" style={styles.heading}>Câu trả lời đã gửi</Text>}
      {claim.answers.map((answer, index) => {
        const question = answer.questionText
          ?? current?.questions.find(question => question.questionId === answer.questionId)?.text;
        return <View key={answer.questionId} style={styles.card}>
          <Text style={styles.heading}>{question ?? `Câu hỏi ${index + 1}`}</Text>
          {!question && <Text style={styles.muted}>Chưa có nội dung câu hỏi trong dữ liệu yêu cầu.</Text>}
          <Text style={styles.body}>{answer.answer}</Text>
        </View>;
      })}
      {claim.conversationId && <Button title="Trò chuyện" tone="primary" disabled={data.loading}
        onPress={() => { if (claim.conversationId) open(claim.conversationId); }} />}
      {review && claim.status === 'pending' && <>
        <Button title="Chấp nhận" tone="primary" disabled={request.pending || data.loading} onPress={() => confirm('approve')} />
        <Button title="Từ chối" disabled={request.pending || data.loading} onPress={() => confirm('reject')} />
      </>}
    </>}
  </Page>;
}
