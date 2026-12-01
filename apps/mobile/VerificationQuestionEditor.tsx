import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Button, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { foundPostApi, FoundPostError, type QuestionSuggestions, type QuestionTarget, type VerificationQuestions } from './found-post-api';

type Mode = 'load' | 'save' | 'suggest' | 'compare';
type Failure = 'load' | 'save' | 'suggest' | 'session' | 'forbidden' | 'missing' | 'validation';

const valid = (value: string) => {
  const length = [...value].length;
  return length >= 10 && length <= 200 && Boolean(value.trim()) && !value.includes('\0');
};

export default function VerificationQuestionEditor({
  token, target, initial, focusId, disabled = false, onSaved, onLogin, onBack, onDenied,
}: {
  token: string; target: QuestionTarget; initial?: VerificationQuestions; focusId?: string; disabled?: boolean;
  onSaved?: (questions: VerificationQuestions) => void; onLogin: () => void; onBack: () => void;
  onDenied: (status: 401 | 403 | 404) => void;
}) {
  const [stored, setStored] = useState<VerificationQuestions | undefined>(initial);
  const [entries, setEntries] = useState(initial?.length ? initial.map(question => question.text) : ['']);
  const [mode, setMode] = useState<Mode>();
  const [failure, setFailure] = useState<Failure>();
  const [locked, setLocked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [validate, setValidate] = useState(false);
  const [unknownSave, setUnknownSave] = useState(false);
  const [comparison, setComparison] = useState<VerificationQuestions>();
  const [suggestions, setSuggestions] = useState<QuestionSuggestions>();
  const [selected, setSelected] = useState<number[]>([]);
  const [focusIndex, setFocusIndex] = useState(() => initial?.findIndex(question => question.questionId === focusId) ?? -1);
  const active = useRef<AbortController | null>(null);
  const fields = useRef<Array<ComponentRef<typeof TextInput> | null>>([]);
  const slots = 3 - entries.filter(value => value !== '').length;
  const busy = Boolean(mode) || disabled;

  function display(questions: VerificationQuestions) {
    setStored(questions);
    setEntries(questions.length ? questions.map(question => question.text) : ['']);
  }

  function confirm(questions: VerificationQuestions) {
    display(questions);
    setUnknownSave(false);
    setComparison(undefined);
    setSaved(true);
    onSaved?.(questions);
  }

  function run(operation: Mode, action: (api: ReturnType<typeof foundPostApi>, signal: AbortSignal) => Promise<void>) {
    if (active.current || disabled) return;
    const controller = new AbortController();
    active.current = controller;
    setMode(operation);
    setFailure(undefined);
    const api = foundPostApi(token, controller.signal);
    const timer = setTimeout(() => {
      if (active.current !== controller) return;
      active.current = null;
      controller.abort();
      setMode(undefined);
      if (operation === 'save') setUnknownSave(true);
      else setFailure(operation === 'compare' ? 'save' : operation);
    }, 12000);
    void action(api, controller.signal).catch(async (error: unknown) => {
      if (active.current !== controller) return;
      const status = error instanceof FoundPostError ? error.status : 0;
      if (status === 401 || status === 403 || status === 404) {
        display([]);
        setSuggestions(undefined);
        setComparison(undefined);
        setUnknownSave(false);
        setFailure(status === 401 ? 'session' : status === 403 ? 'forbidden' : 'missing');
        onDenied(status);
        return;
      }
      if (error instanceof FoundPostError && error.code === 'VERIFICATION_QUESTIONS_LOCKED') {
        display([]);
        setSuggestions(undefined);
        setComparison(undefined);
        setLocked(true);
        setUnknownSave(false);
        try {
          const questions = await api.readQuestions(target);
          if (!controller.signal.aborted) display(questions);
        } catch (readError) {
          if (active.current !== controller) return;
          const readStatus = readError instanceof FoundPostError ? readError.status : 0;
          setFailure(readStatus === 401 ? 'session' : readStatus === 403 ? 'forbidden' : readStatus === 404 ? 'missing' : 'load');
          if (readStatus === 401 || readStatus === 403 || readStatus === 404) onDenied(readStatus);
        }
      } else if (operation === 'save') {
        if (status === 400 || status === 422) setFailure('validation');
        else setUnknownSave(true);
      } else {
        setFailure(operation === 'compare' ? 'save' : operation);
      }
    }).finally(() => {
      clearTimeout(timer);
      if (active.current === controller) { active.current = null; setMode(undefined); }
    });
  }

  function load() {
    run('load', async (api, signal) => {
      const questions = await api.readQuestions(target);
      if (!signal.aborted) display(questions);
    });
  }

  useEffect(() => {
    if (initial === undefined) load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
    // Callers key the editor by resource and remount the parent when the session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focusIndex < 0) return;
    const frame = requestAnimationFrame(() => fields.current[focusIndex]?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusIndex]);

  function save() {
    setValidate(true);
    if (entries.some(value => !valid(value))) return;
    run('save', async (api, signal) => {
      const result = await api.writeQuestions(target, entries);
      if (!signal.aborted) confirm(result.questions);
      else if (active.current?.signal === signal) setUnknownSave(true);
    });
  }

  function compare() {
    run('compare', async (api, signal) => {
      const actual = await api.readQuestions(target);
      if (signal.aborted) return;
      if (actual.length === entries.length && actual.every((question, index) => question.text === entries[index])) confirm(actual);
      else setComparison(actual);
    });
  }

  function suggest() {
    setSelected([]);
    run('suggest', async (api, signal) => {
      const result = await api.suggestQuestions(target);
      if (!signal.aborted) setSuggestions(result);
    });
  }

  if (failure === 'session') return <View style={styles.group}>
    <Text accessibilityRole="alert">Phiên đã hết hạn. Hãy đăng nhập lại.</Text>
    <Button title="Đăng nhập lại" onPress={onLogin} />
  </View>;
  if (failure === 'forbidden' || failure === 'missing') return <View style={styles.group}>
    <Text accessibilityRole="alert">{failure === 'forbidden' ? 'Bạn không có quyền thao tác.' : 'Bài viết không khả dụng.'}</Text>
    <Button title="Quay lại" onPress={onBack} />
  </View>;
  if (failure === 'load') return <View style={styles.group}>
    <Text accessibilityRole="alert">{locked ? 'Câu hỏi đã khóa. Chưa tải được danh sách đã lưu.' : 'Chưa tải được câu hỏi.'}</Text>
    <Button title="Thử tải lại" disabled={busy} onPress={load} />
  </View>;
  if (stored === undefined) return <ActivityIndicator accessibilityLabel="Đang tải câu hỏi" color="#1E4BDD" />;
  if (locked || (saved && target.kind === 'post')) return <View style={styles.group}>
    <Text style={styles.title}>{locked ? 'Câu hỏi đã khóa' : 'Đã lưu câu hỏi'}</Text>
    {locked && <Text>Bài đã nhận yêu cầu nhận đồ. Bạn có thể xem lại câu hỏi đã lưu.</Text>}
    {stored.map((question, index) => <View key={question.questionId} style={styles.card}>
      <Text style={styles.label}>Câu hỏi {index + 1}</Text><Text>{question.text}</Text>
    </View>)}
    <Button title="Quay lại bài viết" onPress={onBack} />
  </View>;
  if (suggestions || mode === 'suggest' || failure === 'suggest') return <View style={styles.group}>
    <Text style={styles.title}>Gợi ý câu hỏi</Text>
    {mode === 'suggest' && <ActivityIndicator accessibilityLabel="Đang lấy gợi ý" color="#1E4BDD" />}
    {failure === 'suggest' && <>
      <Text accessibilityRole="alert">Chưa lấy được gợi ý. Các câu đang nhập vẫn được giữ.</Text>
      <Button title="Thử lại" onPress={suggest} />
    </>}
    {suggestions && <>
      {suggestions.source === 'categoryTemplate' && <Text style={styles.label}>Câu mẫu chung</Text>}
      <Text>Còn chỗ cho {slots} câu hỏi.</Text>
      {suggestions.questions.map((question, index) => {
        const checked = selected.includes(index);
        const full = !checked && selected.length >= slots;
        return <Pressable key={index} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: full }}
          disabled={full} style={[styles.card, checked && styles.checked]}
          onPress={() => setSelected(current => current.includes(index) ? current.filter(i => i !== index) : [...current, index])}>
          <Text>{question}</Text>
        </Pressable>;
      })}
      <Button title="Thêm câu đã chọn" disabled={!selected.length} onPress={() => {
        const chosen = suggestions.questions.filter((_, index) => selected.includes(index)).slice(0, slots);
        setEntries(previous => [...previous.filter(value => value !== ''), ...chosen]);
        setSuggestions(undefined);
      }} />
    </>}
    <Button title="Tiếp tục nhập tay" onPress={() => {
      active.current?.abort();
      active.current = null;
      setMode(undefined);
      setFailure(undefined);
      setSuggestions(undefined);
    }} />
  </View>;

  return <View style={styles.group}>
    <Text accessibilityRole="header" style={styles.title}>Câu hỏi xác minh</Text>
    <Text>Đặt 1–3 câu về dấu hiệu riêng của đồ vật. Mỗi câu dài 10–200 ký tự.</Text>
    {entries.map((value, index) => <View key={index} style={styles.group}>
      <Text style={styles.label}>Câu hỏi {index + 1}</Text>
      <TextInput ref={field => { fields.current[index] = field; }} accessibilityLabel={`Câu hỏi ${index + 1}`}
        editable={!busy && !unknownSave} multiline style={[styles.card, validate && !valid(value) && styles.invalid]}
        value={value} onChangeText={text => setEntries(items => items.map((item, i) => i === index ? text : item))} />
      <Text style={styles.count}>{[...value].length}/200</Text>
      {validate && !valid(value) && <Text accessibilityRole="alert" style={styles.error}>Nhập câu hỏi hợp lệ dài 10–200 ký tự.</Text>}
      {entries.length > 1 && <Button title={`Bỏ câu ${index + 1}`} disabled={busy || unknownSave}
        onPress={() => setEntries(items => items.filter((_, i) => i !== index))} />}
    </View>)}
    {unknownSave ? <>
      <Text accessibilityRole="alert">Chưa rõ câu hỏi đã được lưu.</Text>
      {comparison ? <>
        <Text style={styles.label}>Bản đã lưu</Text>
        {comparison.length ? comparison.map(question => <Text key={question.questionId}>{question.text}</Text>) : <Text>Chưa có câu hỏi.</Text>}
        <Button title="Quay lại chỉnh hoặc lưu" onPress={() => {
          setStored(comparison);
          setComparison(undefined);
          setUnknownSave(false);
        }} />
      </> : <Button title="Kiểm tra lần lưu" disabled={busy} onPress={compare} />}
      {failure === 'save' && <Text accessibilityRole="alert">Chưa đọc lại được câu hỏi. Thử kiểm tra lần nữa.</Text>}
    </> : <>
      {failure === 'validation' && <Text accessibilityRole="alert" style={styles.error}>Kiểm tra lại số lượng và nội dung câu hỏi.</Text>}
      {entries.length < 3 && <Button title="Thêm câu hỏi" disabled={busy} onPress={() => {
        setFocusIndex(entries.length);
        setEntries(previous => [...previous, '']);
      }} />}
      <Button title="Gợi ý câu hỏi" disabled={busy || slots < 1} onPress={suggest} />
      <Button title={mode === 'save' ? 'Đang lưu…' : target.kind === 'draft' ? 'Xem trước' : 'Lưu câu hỏi'}
        disabled={busy} onPress={save} />
    </>}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  title: { color: '#10192C', fontSize: 23, fontWeight: '700' },
  label: { color: '#10192C', fontWeight: '600' },
  card: { minHeight: 48, borderWidth: 1, borderColor: '#D8E3F2', borderRadius: 11,
    backgroundColor: '#fff', color: '#10192C', padding: 12, justifyContent: 'center' },
  checked: { borderColor: '#1E4BDD', backgroundColor: '#EEF5FF' },
  count: { color: '#506279', textAlign: 'right' },
  invalid: { borderColor: '#D44B52' },
  error: { color: '#A72735' },
});
