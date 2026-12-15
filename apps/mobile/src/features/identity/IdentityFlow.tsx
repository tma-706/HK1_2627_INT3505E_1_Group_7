import { useEffect } from 'react';
import { BackHandler, StyleSheet, Text } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import { googleEnabled } from './google-api';
import IdentityScreen, { IdentityLayout, styles as identityStyles, timeLeft } from './IdentityScreen';
import type { IdentityScreenName } from './identity-state';
import PasswordResetFlow from './PasswordResetFlow';
import type { useIdentityFlow } from './use-identity-flow';

export default function IdentityFlow({ screen, flow, onBack }: {
  screen: IdentityScreenName;
  flow: ReturnType<typeof useIdentityFlow>;
  onBack: () => void;
}) {
  const {
    email, password, code, pending, invalidField, feedback, remaining, resendSeconds, resetFlow,
    googlePreview, googleMessage, googleWaiting, googleSeconds, backFromVerification,
    edit, editCode, submitForm, resendCode, openPasswordReset, closePasswordReset,
    startGoogle, confirmGoogle, cancelGooglePreview,
  } = flow;

  function back() {
    if (googlePreview) return cancelGooglePreview();
    if (screen === 'verifyEmail') return backFromVerification();
    onBack();
  }

  useEffect(() => {
    if (resetFlow) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  });

  if (resetFlow) return <PasswordResetFlow initialEmail={email} onClose={closePasswordReset} />;

  if (screen === 'login' && googlePreview) return <IdentityLayout title="Đăng ký bằng Google" onBack={cancelGooglePreview}>
    <Text style={styles.prompt}>Tạo tài khoản Lost &amp; Found</Text>
    <Text style={identityStyles.body}>Email Google đã xác thực</Text>
    <Text style={identityStyles.address}>{googlePreview.email}</Text>
    <Button title={pending ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'} onPress={confirmGoogle} tone="primary" disabled={pending} />
    <Button title="Chọn tài khoản Google khác" onPress={() => { cancelGooglePreview(); startGoogle(); }} tone="plain" disabled={pending} />
  </IdentityLayout>;
  return <IdentityScreen screen={screen} email={email} password={password}
    code={code} pending={pending} invalidField={invalidField} feedback={feedback}
    remaining={screen === 'register' ? 0 : remaining} resendSeconds={resendSeconds}
    onBack={back} edit={edit} setCode={editCode} submitForm={submitForm}
    resend={resendCode} openPasswordReset={openPasswordReset}
    google={googleEnabled && screen === 'login' ? {
      onPress: startGoogle, waiting: googleWaiting, disabled: googleSeconds > 0,
      message: googleSeconds ? 'Thử Google lại sau ' + timeLeft(googleSeconds) + '.' : googleMessage,
    } : undefined} />;
}

const styles = StyleSheet.create({
  prompt: { color: colors.ink, fontSize: 18, fontWeight: '800' },
});
