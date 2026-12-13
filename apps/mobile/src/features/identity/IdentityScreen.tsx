import { useState, type ReactNode } from 'react';
import { GoogleButton } from './GoogleButton';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, colors, Header, Screen as MobileScreen } from '../../shared/ui/MobileUI';

export type IdentityScreenName = keyof typeof headings;
export type Feedback = { kind: 'invalid' | 'retry' | 'forbidden' | 'credentials' | 'success'; message: string };
const headings = { register: 'Đăng ký', login: 'Đăng nhập', verifyEmail: 'Xác thực email' };

export function IdentityLayout({ title, onBack, backLabel, children }: {
  title: string; onBack: () => void; backLabel?: string; children: ReactNode;
}) {
  return <MobileScreen>
    <Header title={title} onBack={onBack} backLabel={backLabel} />
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.form}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  </MobileScreen>;
}

export type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  hint?: string;
};

export function EmailInput({ label, value, onChange, disabled, error, readOnly }: FieldProps & { readOnly?: boolean }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange}
      editable={!disabled && !readOnly} keyboardType="email-address" autoCapitalize="none"
      autoCorrect={false} autoComplete="email" style={[styles.input, readOnly && styles.readOnly, error && styles.invalid]} />
    {error && <Text accessibilityRole="alert" style={styles.alert}>{error}</Text>}
  </View>;
}

export function PasswordInput({ label, value, onChange, disabled, error, hint, current, reveal = true }:
  FieldProps & { current?: boolean; reveal?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View style={[styles.passwordInput, error && styles.invalid]}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled}
        secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false}
        autoComplete={current ? 'current-password' : 'new-password'} style={styles.passwordText} />
      {reveal && <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Ẩn ' + label.toLowerCase() : 'Hiện ' + label.toLowerCase()}
        onPress={() => setVisible(value => !value)} style={styles.eyeTarget}>
        <View style={styles.eye}><View style={styles.pupil} />{visible && <View style={styles.eyeSlash} />}</View>
      </Pressable>}
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.alert}>{error}</Text> : hint && <Text style={styles.hint}>{hint}</Text>}
  </View>;
}

export function EmailCodeInput({ value, onChange, disabled, error, hint }: Omit<FieldProps, 'label'>) {
  return <View style={styles.field}>
    <Text style={styles.label}>Mã 6 số</Text>
    <TextInput accessibilityLabel="Mã 6 số" value={value} editable={!disabled}
      onChangeText={text => onChange(text.replace(/[^0-9]/g, '').slice(0, 6))}
      keyboardType="number-pad" autoComplete="one-time-code" autoCorrect={false}
      style={[styles.input, styles.code, error && styles.invalid]} />
    {error ? <Text accessibilityRole="alert" style={styles.alert}>{error}</Text> : hint && <Text style={styles.hint}>{hint}</Text>}
  </View>;
}

export function timeLeft(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function retryDeadline(response: Response) {
  const retry = Number(response.headers.get('Retry-After'));
  return Date.now() + (Number.isInteger(retry) && retry > 0 && retry <= 900 ? retry : 900) * 1000;
}

export function Resend({ seconds, pending, onPress }: { seconds: number; pending: boolean; onPress: () => void }) {
  return <Button title={seconds ? 'Gửi lại sau ' + timeLeft(seconds) : 'Gửi lại mã'}
    tone="plain" onPress={onPress} disabled={pending || seconds > 0} />;
}

type Props = {
  screen: IdentityScreenName;
  email: string;
  password: string;
  code: string;
  pending: boolean;
  invalidField?: 'email' | 'password' | 'code';
  feedback?: Feedback;
  remaining: number;
  resendSeconds: number;
  onBack: () => void;
  edit: (field: 'email' | 'password', value: string) => void;
  setCode: (value: string) => void;
  submitForm: () => void;
  resend: () => void;
  openPasswordReset: () => void;
  google?: { onPress: () => void; waiting: boolean; disabled: boolean; message?: string };
};

export default function IdentityScreen(props: Props) {
  const { screen, email, password, code, pending, invalidField, feedback, remaining, resendSeconds,
    onBack, edit, setCode, submitForm, resend, openPasswordReset, google } = props;
  const verifying = screen === 'verifyEmail';
  const signingIn = screen === 'login';
  const title = verifying ? 'Xác nhận' : headings[screen];
  const error = (field: Props['invalidField']) => invalidField === field ? feedback?.message : undefined;
  const waiting = remaining > 0 ? 'Thử lại sau ' + timeLeft(remaining) + '.' : undefined;
  const status = !invalidField ? feedback : undefined;
  return <IdentityLayout title={headings[screen]} onBack={onBack}>
    {status?.kind === 'success' && !verifying && <Text accessibilityLiveRegion="polite" style={styles.success}>{status.message}</Text>}
    {verifying ? <>
      <Text style={styles.body}>Nhập mã trong email <Text style={styles.address}>{email.trim().toLowerCase()}</Text>.</Text>
      <EmailCodeInput value={code} onChange={setCode} disabled={pending} error={waiting ?? error('code')} />
    </> : <>
      <EmailInput label="Email" value={email} onChange={value => edit('email', value)} disabled={pending} error={error('email')} />
      <PasswordInput key={screen} label="Mật khẩu" value={password} onChange={value => edit('password', value)}
        current={signingIn} reveal={!signingIn} disabled={pending}
        hint={signingIn ? undefined : 'Từ 15 đến 128 ký tự.'} error={waiting ?? error('password')} />
    </>}
    {status && (status.kind !== 'success' || verifying) && <Text accessibilityRole="alert" style={status.kind === 'success' ? styles.success : styles.alert}>{status.message}</Text>}
    <Button title={pending ? 'Đang xử lý…' : title} tone="primary" onPress={submitForm} disabled={pending || remaining > 0} />
    {verifying && <Resend seconds={resendSeconds} pending={pending} onPress={resend} />}
    {signingIn && <Button title="Quên mật khẩu?" tone="plain" onPress={openPasswordReset} disabled={pending} />}
    {signingIn && google && <>
      <View style={styles.separator}><View style={styles.rule} /><Text style={styles.hint}>Hoặc</Text><View style={styles.rule} /></View>
      <GoogleButton title={google.waiting ? 'Đang xác thực…' : 'Tiếp tục với Google'}
        disabled={pending || google.disabled} onPress={google.onPress} />
      {google.message && <Text accessibilityLiveRegion="polite" style={styles.alert}>{google.message}</Text>}
    </>}
  </IdentityLayout>;
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  separator: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 18, paddingTop: 12, paddingBottom: 32 },
  form: { width: '100%', maxWidth: 440, gap: 12 },
  field: { gap: 5 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted },
  address: { fontWeight: '700', color: colors.ink },
  hint: { color: colors.muted, fontSize: 14 },
  input: { borderColor: colors.border, borderWidth: 1, borderRadius: 14, minHeight: 48, color: colors.ink,
    backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  readOnly: { backgroundColor: colors.soft, color: colors.muted },
  passwordInput: { flexDirection: 'row', alignItems: 'center', borderColor: colors.border, borderWidth: 1,
    borderRadius: 14, backgroundColor: colors.surface, minHeight: 48 },
  passwordText: { flex: 1, color: colors.ink, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  eyeTarget: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  eye: { width: 18, height: 12, borderRadius: 9, borderWidth: 1.5, borderColor: colors.muted,
    alignItems: 'center', justifyContent: 'center' },
  pupil: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.muted },
  eyeSlash: { position: 'absolute', width: 19, height: 1.5, backgroundColor: colors.muted, transform: [{ rotate: '-40deg' }] },
  code: { letterSpacing: 4 },
  invalid: { borderColor: colors.error },
  alert: { color: colors.error, fontSize: 14, lineHeight: 20 },
  success: { color: '#31523B', backgroundColor: '#E9EFEA', padding: 10, borderRadius: 10, fontSize: 14 },
});
