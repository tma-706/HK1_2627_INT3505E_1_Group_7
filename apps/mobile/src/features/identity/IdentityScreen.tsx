import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Button, colors, Header, Icon, Screen as MobileScreen } from '../../shared/ui/MobileUI';

export type IdentityScreenName = keyof typeof headings;
export type IdentityField = 'email' | 'password' | 'passwordConfirmation';
export type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };
const headings = {
  register: 'Đăng ký tài khoản', verified: 'Xác thực thành công', login: 'Đăng nhập', admin: 'Quản trị',
  checkEmail: 'Kiểm tra email', verifyEmail: 'Xác thực email', resendEmail: 'Gửi lại email xác thực',
  resetRequest: 'Quên mật khẩu', resetCheckEmail: 'Kiểm tra email đặt lại mật khẩu', resetPassword: 'Nhập mật khẩu mới',
  resetSuccess: 'Đã đặt lại mật khẩu', resetInvalidLink: 'Liên kết thiếu thông tin',
  resetExpiredLink: 'Liên kết không còn hiệu lực', resetSignOut: 'Đăng xuất để đặt lại mật khẩu',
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
  passwordConfirmation: string;
  verificationLink: string;
  pending: boolean;
  invalidField?: IdentityField;
  feedback?: Feedback;
  remaining: number;
  resetRemaining: number;
  onBack: () => void;
  backLabel?: string;
  navigate: (screen: IdentityScreenName) => void;
  edit: (field: IdentityField, value: string) => void;
  setVerificationLink: (value: string) => void;
  submitForm: (earlyLoginRetry?: boolean) => void;
  confirmEmail: (link: string) => void;
  logout: () => void;
};

export default function IdentityScreen({
  screen, email, password, passwordConfirmation, verificationLink, pending, invalidField, feedback, remaining, resetRemaining,
  onBack, backLabel = 'Về bảng tin', navigate, edit, setVerificationLink, submitForm, confirmEmail, logout,
}: Props) {
  const cooling = screen === 'login' && remaining > 0;
  const credentials = screen === 'register' || screen === 'login';
  const newPassword = screen === 'resetPassword';
  const emailForm = credentials || screen === 'resendEmail' || screen === 'resetRequest';
  const resetCooling = (screen === 'resetRequest' || screen === 'resetCheckEmail') && resetRemaining > 0;
  const passwordLabel = newPassword ? 'Mật khẩu mới' : 'Mật khẩu';
  const primaryLabel = screen === 'register' ? 'Đăng ký' : screen === 'resendEmail' ? 'Gửi lại email'
    : screen === 'resetRequest' ? 'Gửi yêu cầu' : newPassword ? 'Đặt lại mật khẩu' : 'Đăng nhập';
  const pendingLabel = screen === 'login' ? 'Đang đăng nhập…' : screen === 'verifyEmail' ? 'Đang xác thực…'
    : newPassword ? 'Đang đặt lại mật khẩu…' : screen === 'resetCheckEmail' ? 'Đang gửi lại yêu cầu…'
      : screen === 'resetRequest' ? 'Đang gửi yêu cầu…' : 'Đang xử lý…';

  return (
    <MobileScreen>
      <Header title={headings[screen]} onBack={onBack} backLabel={backLabel} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <View style={styles.brandMark}><Icon name="item" color={colors.surface} size={26} /></View>
            <Text style={styles.brand}>Campus Lost &amp; Found</Text>
          </View>
          <View style={styles.card}>
            {emailForm && <>
              {screen === 'login' && <Text style={styles.hint}>Dùng tài khoản đã xác thực email.</Text>}
              <Text style={styles.label}>Email</Text>
              <TextInput accessibilityLabel="Email" value={email} onChangeText={value => edit('email', value)}
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                style={[styles.input, invalidField === 'email' && styles.invalid]} />
              {invalidField === 'email' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
            </>}
            {(credentials || newPassword) && <>
              <Text style={styles.label}>{passwordLabel}</Text>
              <TextInput accessibilityLabel={passwordLabel} value={password} onChangeText={value => edit('password', value)}
                secureTextEntry autoCapitalize="none" autoCorrect={false}
                autoComplete={screen === 'login' ? 'current-password' : 'new-password'}
                style={[styles.input, invalidField === 'password' && styles.invalid]} />
              {invalidField === 'password'
                ? <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>
                : screen !== 'login' && <Text style={styles.hint}>Từ 15 đến 128 ký tự.</Text>}
            </>}
            {newPassword && <>
              <Text style={styles.label}>Xác nhận mật khẩu mới</Text>
              <TextInput accessibilityLabel="Xác nhận mật khẩu mới" value={passwordConfirmation}
                onChangeText={value => edit('passwordConfirmation', value)} secureTextEntry autoCapitalize="none"
                autoCorrect={false} autoComplete="new-password"
                style={[styles.input, invalidField === 'passwordConfirmation' && styles.invalid]} />
              {invalidField === 'passwordConfirmation' && <Text accessibilityRole="alert" style={styles.alert}>{feedback?.message}</Text>}
            </>}
            {pending && <View style={styles.notice} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.body}>{pendingLabel}</Text>
            </View>}
            {feedback && !invalidField && <Text accessibilityRole="alert" style={styles.alert}>{feedback.message}</Text>}
            {resetCooling && <Text accessibilityLiveRegion="polite" style={styles.body}>
              {`Bạn có thể gửi lại sau ${resetRemaining} giây.`}
            </Text>}
            {(emailForm || newPassword) && <>
              {cooling && <Text accessibilityLiveRegion="polite" style={styles.body}>
                {`Đăng nhập tạm thời bị khóa. Có thể thử lại sau ${remaining} giây.`}
              </Text>}
              <Action label={feedback?.kind === 'retry' ? 'Thử lại' : primaryLabel}
                onPress={() => submitForm()} disabled={pending || cooling || resetCooling} />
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
            {screen === 'login' && feedback?.kind === 'forbidden' && <Action secondary label="Gửi lại email xác thực"
              onPress={() => navigate('resendEmail')} disabled={pending} />}
            {screen === 'login' && <Action secondary label="Quên mật khẩu?" onPress={() => navigate('resetRequest')} disabled={pending} />}
            {screen === 'resetCheckEmail' && <>
              <Text style={styles.body}>Đã tiếp nhận yêu cầu. Nếu tài khoản đủ điều kiện, email sẽ có liên kết đặt lại mật khẩu.</Text>
              <Action label="Gửi lại email" onPress={() => submitForm()} disabled={pending || resetCooling} />
              <Action secondary label="Sửa email" onPress={() => navigate('resetRequest')} />
            </>}
            {(screen === 'resetInvalidLink' || screen === 'resetExpiredLink' || (newPassword && feedback?.kind === 'invalid' && !invalidField)) &&
              <Action secondary label="Yêu cầu liên kết mới" onPress={() => navigate('resetRequest')} />}
            {screen === 'resetSignOut' && <>
              <Text style={styles.body}>Đăng xuất khỏi phiên hiện tại để tiếp tục đặt lại mật khẩu.</Text>
              <Action label="Đăng xuất và tiếp tục" onPress={logout} disabled={pending} />
            </>}
            {screen === 'resetSuccess' && <>
              <Text style={styles.body}>Bạn có thể đăng nhập bằng mật khẩu mới.</Text>
              <Action label="Đăng nhập" onPress={() => navigate('login')} />
            </>}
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
