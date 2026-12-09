import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../../shared/ui/MobileUI';

export type IdentityScreenName = keyof typeof headings;
export type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };
const headings = {
  register: 'Đăng ký tài khoản', verified: 'Xác thực thành công', login: 'Đăng nhập', admin: 'Quản trị',
  checkEmail: 'Kiểm tra email', verifyEmail: 'Xác thực email', resendEmail: 'Gửi lại email xác thực',
};

function Action({ label, onPress, disabled, secondary = false, testID }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; testID?: string;
}) {
  return <Button title={label} onPress={onPress} disabled={disabled} testID={testID} tone={secondary ? 'plain' : 'primary'} />;
}

type Props = {
  screen: IdentityScreenName;
  email: string;
  password: string;
  verificationLink: string;
  pending: boolean;
  invalidField?: 'email' | 'password';
  feedback?: Feedback;
  remaining: number;
  onBack: () => void;
  navigate: (screen: IdentityScreenName) => void;
  edit: (field: 'email' | 'password', value: string) => void;
  setVerificationLink: (value: string) => void;
  submitForm: (earlyLoginRetry?: boolean) => void;
  confirmEmail: (link: string) => void;
  logout: () => void;
};

export default function IdentityScreen({
  screen, email, password, verificationLink, pending, invalidField, feedback, remaining,
  onBack, navigate, edit, setVerificationLink, submitForm, confirmEmail, logout,
}: Props) {
  const cooling = screen === 'login' && remaining > 0;
  const credentials = screen === 'register' || screen === 'login';
  const form = credentials || screen === 'resendEmail';
  const primaryLabel = screen === 'register' ? 'Đăng ký' : screen === 'resendEmail' ? 'Gửi lại email' : 'Đăng nhập';

  return (
    <MobileScreen>
      <Header title={headings[screen]} onBack={onBack} backLabel="Về bảng tin" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <View style={styles.brandMark}><Icon name="item" color={colors.surface} size={26} /></View>
            <Text style={styles.brand}>Campus Lost &amp; Found</Text>
          </View>
          <View style={styles.card}>
            {form && <>
              {screen === 'login' && <Text style={styles.hint}>Dùng tài khoản đã xác thực email.</Text>}
              <Text style={styles.label}>Email</Text>
              <TextInput accessibilityLabel="Email" value={email} onChangeText={value => edit('email', value)}
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                style={[styles.input, invalidField === 'email' && styles.invalid]} />
              {invalidField === 'email' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
              {credentials && <>
                <Text style={styles.label}>Mật khẩu</Text>
                <TextInput accessibilityLabel="Mật khẩu" value={password} onChangeText={value => edit('password', value)}
                  secureTextEntry autoCapitalize="none" autoCorrect={false}
                  autoComplete={screen === 'register' ? 'new-password' : 'current-password'}
                  style={[styles.input, invalidField === 'password' && styles.invalid]} />
                {invalidField === 'password'
                  ? <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>
                  : screen === 'register' && <Text style={styles.hint}>Từ 15 đến 128 ký tự.</Text>}
              </>}
            </>}
            {pending && <View style={styles.notice} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.body}>{screen === 'login' ? 'Đang đăng nhập…' : screen === 'verifyEmail' ? 'Đang xác thực…' : 'Đang xử lý…'}</Text>
            </View>}
            {feedback && !invalidField && <Text accessibilityRole="alert" style={styles.alert}>{feedback.message}</Text>}
            {form && <>
              {cooling && <Text accessibilityLiveRegion="polite" style={styles.body}>
                {`Đăng nhập tạm thời bị khóa. Có thể thử lại sau ${remaining} giây.`}
              </Text>}
              <Action label={feedback?.kind === 'retry' ? 'Thử lại' : primaryLabel}
                onPress={() => submitForm()} disabled={pending || cooling} />
              {cooling && <Action secondary label="Đã mở khóa? Thử lại"
                onPress={() => submitForm(true)} disabled={pending} />}
            </>}
            {screen === 'checkEmail' && <>
              <Text style={styles.body}>Đã tiếp nhận yêu cầu. Hãy sao chép liên kết xác thực trong email.</Text>
              <Action label="Nhập liên kết xác thực" onPress={() => navigate('verifyEmail')} />
              <Action secondary label="Gửi lại email xác thực" onPress={() => navigate('resendEmail')} />
              <Action label="Đăng nhập" onPress={() => navigate('login')} />
            </>}
            {screen === 'verifyEmail' && !pending && <>
              <TextInput accessibilityLabel="Liên kết xác thực" placeholder="Dán liên kết từ email"
                value={verificationLink} onChangeText={setVerificationLink}
                autoCapitalize="none" autoCorrect={false} style={styles.input} />
              <Action label="Xác thực email" onPress={() => confirmEmail(verificationLink)} />
              <Action secondary label="Gửi lại email xác thực" onPress={() => navigate('resendEmail')} />
              <Action secondary label="Đăng nhập" onPress={() => navigate('login')} />
            </>}
            {screen === 'login' && <Action secondary label="Gửi lại email xác thực"
              onPress={() => navigate('resendEmail')} disabled={pending} />}
            {screen === 'login' && <Action secondary label="Nhập liên kết xác thực"
              onPress={() => navigate('verifyEmail')} disabled={pending} />}
            {screen === 'verified' && <>
              <Text style={[styles.body, styles.notice]}>Email đã được xác thực. Bạn có thể đăng nhập.</Text>
              <Action label="Đăng nhập" onPress={() => navigate('login')} />
            </>}
            {screen === 'admin' && <>
              <Text style={styles.body}>Phiên Admin đã được xác nhận. Các chức năng quản trị đang chờ triển khai.</Text>
              <Action label="Đăng xuất" onPress={logout} disabled={pending} />
            </>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </MobileScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 18, paddingBottom: 32, gap: 16 },
  hero: { width: '100%', maxWidth: 440, minHeight: 128, borderRadius: 26, gap: 10, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.dark, padding: 18, marginTop: 10 },
  brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  brand: { color: colors.surface, fontSize: 23, fontWeight: '800', textAlign: 'center', letterSpacing: -0.6 },
  card: { width: '100%', maxWidth: 440, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1,
    borderRadius: 24, padding: 20, gap: 12 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 14 },
  input: { borderColor: colors.border, borderWidth: 1, borderRadius: 15, minHeight: 48, color: colors.ink,
    backgroundColor: colors.canvas, padding: 12, fontSize: 16 },
  invalid: { borderColor: colors.error },
  alert: { color: colors.error, fontSize: 15, lineHeight: 21 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.soft, padding: 12, borderRadius: 15 },
});
