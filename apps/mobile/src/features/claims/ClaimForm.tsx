import { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button } from '../../shared/ui/MobileUI';
import { ClaimChatError, getVerificationQuestions, submitClaim } from './claim-chat-api';
import { deniedStatus, displayTime, Page, ReadStatus, requestError, styles } from './ClaimChatUI';
import { useRead, useWrite } from './use-claim-request';

const uncertainNotice = 'Chưa rõ yêu cầu đã được gửi hay chưa. Hãy kiểm tra trong Yêu cầu của tôi.';

export default function ClaimForm({ active, token, postId, onBack, onLogin, openMyClaims, initiallyUncertain, onUncertainChange }: {
  active: boolean; onLogin: () => void; initiallyUncertain: boolean; onUncertainChange: (uncertain: boolean) => void;
  token: string; postId: string; onBack: () => void; openMyClaims: () => void;
}) {
  const read = useCallback((signal: AbortSignal) => getVerificationQuestions(token, postId, false, signal), [token, postId]);
  const request = useWrite();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [uncertain, setUncertain] = useState(initiallyUncertain);
  const [postDenied, setPostDenied] = useState<ClaimChatError>();
  const data = useRead(read, active && !submitted && !uncertain && !postDenied);
  const denied = deniedStatus(postDenied ?? data.error);
  const questions = data.value?.questions ?? [];

  useEffect(() => {
    if (denied) setAnswers({});
    else if (data.value) {
      const ids = new Set(data.value.questions.map(question => question.questionId));
      setAnswers(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
    }
  }, [data.value, denied]);

  function send() {
    if (!active || denied || request.pending || data.loading || uncertain || submitted) return;
    const payload = questions.map(question => ({
      questionId: question.questionId, answer: (answers[question.questionId] ?? '').trim(),
    }));
    if (!payload.length || payload.some(answer => !answer.answer)) return;
    setNotice('');
    request.write(signal => {
      // A cancelled client request can still commit. Keep this marker outside the screen.
      onUncertainChange(true);
      return submitClaim(token, postId, { answers: payload }, signal);
    }, () => {
      onUncertainChange(false);
      setSubmitted(true);
    }, error => {
      if (!(error instanceof ClaimChatError) || error.status >= 500) {
        setUncertain(true);
        return;
      }
      onUncertainChange(false);
      if (deniedStatus(error)) {
        setPostDenied(error);
        setAnswers({});
        data.clear();
      } else if (error.status === 422 && error.answersCode === 'CLAIM_QUESTIONS_CHANGED') {
        setNotice('Câu hỏi đã thay đổi. Kiểm tra bộ câu hỏi mới trước khi gửi lại.');
        data.refresh();
      } else if (error.status === 429) {
        setNotice(error.retryAfter === undefined ? 'Bạn đã dùng hết lượt gửi yêu cầu.'
          : `Bạn đã dùng hết lượt gửi yêu cầu. Có thể thử lại từ ${displayTime(new Date(Date.now() + error.retryAfter * 1000).toISOString(), 'medium')}.`);
      } else {
        setNotice(error.status === 409 ? 'Bài có thể đã ngừng nhận yêu cầu hoặc bạn đã có yêu cầu đang chờ.'
          : 'Dữ liệu gửi chưa hợp lệ. Hãy kiểm tra câu trả lời.');
      }
    });
  }

  const showReadStatus = !submitted && !uncertain && !denied;
  return <Page title="Gửi yêu cầu nhận đồ" onBack={onBack} active={active}
    refresh={showReadStatus ? { run: () => { if (!request.pending && !data.loading) data.refresh(); },
      pending: data.loading, disabled: request.pending } : undefined}>
    {showReadStatus && <ReadStatus {...data} retryButton={false}
      fallback={data.error instanceof ClaimChatError && data.error.status === 409
        ? 'Hiện bạn chưa thể gửi yêu cầu cho bài này. Vuốt xuống để kiểm tra lại.'
        : 'Chưa tải được câu hỏi. Vuốt xuống để thử lại.'} />}
    {denied && <Text accessibilityRole="alert" style={styles.error}>{requestError(postDenied ?? data.error, '')}</Text>}
    {denied === 401 && <Button title="Đăng nhập lại" onPress={onLogin} />}
    {!submitted && !denied && !data.loading && questions.map(question => <View key={question.questionId} style={styles.card}>
      <Text style={styles.heading}>{question.text}</Text>
      <TextInput multiline style={styles.input} accessibilityLabel={question.text}
        placeholder="Câu trả lời của bạn" value={answers[question.questionId] ?? ''}
        editable={!request.pending && !uncertain}
        onChangeText={answer => setAnswers(current => ({ ...current, [question.questionId]: answer }))} />
    </View>)}
    {(uncertain || (!denied && !!notice)) && <Text accessibilityRole="alert" style={styles.error}>
      {uncertain ? uncertainNotice : notice}
    </Text>}
    {submitted && <Text accessibilityLiveRegion="polite" style={styles.heading}>Yêu cầu đang chờ chủ bài duyệt.</Text>}
    {!submitted && !denied && questions.length > 0 && !data.loading && !uncertain &&
      <Button title={request.pending ? 'Đang gửi…' : 'Gửi yêu cầu'} tone="primary" onPress={send}
        disabled={request.pending || questions.some(question => !answers[question.questionId]?.trim())} />}
    {!denied && <Button title="Yêu cầu của tôi" tone={submitted ? 'primary' : 'secondary'} onPress={openMyClaims}
      disabled={request.pending} />}
  </Page>;
}
