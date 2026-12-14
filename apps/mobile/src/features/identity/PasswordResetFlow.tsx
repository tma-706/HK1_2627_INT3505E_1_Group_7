import { useEffect, useRef, useState } from 'react';
import { BackHandler, Text } from 'react-native';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { Button } from '../../shared/ui/MobileUI';
import { EmailCodeInput, EmailInput, IdentityLayout, PasswordInput, Resend, styles, timeLeft } from './IdentityScreen';
import { retryDeadline } from './identity-retry';
import { confirmPasswordReset, requestPasswordReset, resetPassword } from './identity-api';

export default function PasswordResetFlow({ initialEmail, onClose }: {
  initialEmail: string;
  onClose: (email: string, success?: boolean) => void;
}) {
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [grant, setGrant] = useState('');
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>();
  const [fieldError, setFieldError] = useState('');
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController>(null);
  const [resendDeadlines, setResendDeadlines] = useState<Record<string, number>>({});
  const [codeDeadlines, setCodeDeadlines] = useState<Record<string, number>>({});
  const [time, setTime] = useState(Date.now);
  const address = email.trim().toLowerCase();
  const resendSeconds = Math.max(0, Math.ceil(((resendDeadlines[address] ?? 0) - time) / 1000));
  const codeSeconds = Math.max(0, Math.ceil(((codeDeadlines[address] ?? 0) - time) / 1000));
  useEffect(() => {
    if (!resendSeconds && !codeSeconds) return;
    const interval = setInterval(() => setTime(Date.now()), 500);
    return () => clearInterval(interval);
  }, [Boolean(resendSeconds || codeSeconds)]);

  function clear() {
    setNotice(undefined);
    setFieldError('');
  }

  function back() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    if (step === 'email') {
      onClose(email);
      return;
    }
    clear();
    setPassword('');
    setCode('');
    setGrant('');
    setStep('email');
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [step, email, onClose]);
  useEffect(() => () => {
    const request = active.current;
    active.current = null;
    request?.abort();
  }, []);

  async function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setPending(true);
    clear();
    const timer = setTimeout(() => request.abort(), gatewayReadTimeoutMs);
    try {
      await operation(request.signal);
    } catch {
      if (active.current === request) {
        setNotice({ message: step === 'password'
          ? 'Chưa xác nhận được kết quả. Hãy thử lại hoặc quay về Đăng nhập.'
          : 'Chưa nhận được kết quả. Bạn có thể thử lại.', error: true });
      }
    } finally {
      clearTimeout(timer);
      if (active.current === request) {
        active.current = null;
        setPending(false);
      }
    }
  }

  function sendCode() {
    if (resendSeconds) return;
    if (!/^[^\s@]+@[^\s@]+$/.test(address) || address.length > 254) return setFieldError('Hãy nhập địa chỉ email hợp lệ.');
    void run(async signal => {
      const response = await requestPasswordReset({ email: address }, signal);
      if (signal.aborted) return;
      if (response.status === 202) {
        setCode('');
        if (step === 'code') setNotice({ message: 'Đã tiếp nhận yêu cầu gửi lại.' });
        setStep('code');
      } else if (response.status === 429) {
        setTime(Date.now());
        setResendDeadlines(previous => ({ ...previous, [address]: retryDeadline(response) }));
      } else if (response.status === 400) setFieldError('Hãy kiểm tra địa chỉ email.');
      else throw new Error('Password reset request unavailable');
    });
  }

  function confirmCode() {
    if (codeSeconds) return;
    if (!/^[0-9]{6}$/.test(code)) return setFieldError('Hãy nhập đủ 6 chữ số.');
    void run(async signal => {
      const response = await confirmPasswordReset({ email: address, code }, signal);
      if (signal.aborted) return;
      if (response.status === 200) {
        const result: unknown = await response.json();
        if (signal.aborted) return;
        if (!result || typeof result !== 'object' || !('token' in result)
          || typeof result.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.token)) {
          throw new Error('Invalid password reset grant');
        }
        setGrant(result.token);
        setCode('');
        setStep('password');
      } else if (response.status === 429) {
        setTime(Date.now());
        setCodeDeadlines(previous => ({ ...previous, [address]: retryDeadline(response) }));
      } else if (response.status === 400) setFieldError('Mã sai hoặc đã hết hạn.');
      else throw new Error('Password reset confirmation unavailable');
    });
  }

  function savePassword() {
    if ([...password].length < 15 || [...password].length > 128) return setFieldError('Dùng từ 15 đến 128 ký tự.');
    void run(async signal => {
      const response = await resetPassword({ token: grant, newPassword: password }, signal);
      if (signal.aborted) return;
      if (response.status === 204) {
        onClose(email, true);
      } else if (response.status === 410 || response.status === 400) {
        setGrant('');
        setPassword('');
        setStep('email');
        setNotice({ message: 'Phiên đặt lại đã hết hạn. Gửi mã mới.', error: true });
      } else throw new Error('Password reset unavailable');
    });
  }

  const action = step === 'email' ? 'Gửi mã' : step === 'code' ? 'Xác nhận' : 'Đổi mật khẩu';
  return <IdentityLayout title={step === 'password' ? 'Đổi mật khẩu' : 'Quên mật khẩu'} onBack={back}>
    {step !== 'password' && <EmailInput label="Email" value={email} readOnly={step === 'code'} disabled={pending}
      error={step === 'email' ? fieldError || (resendSeconds ? 'Gửi lại sau ' + timeLeft(resendSeconds) + '.' : undefined) : undefined}
      onChange={value => { setEmail(value); setTime(Date.now()); clear(); }} />}
    {step === 'code' && <EmailCodeInput value={code} onChange={value => { setCode(value); clear(); }} disabled={pending}
      hint="Nhập mã trong email." error={fieldError || (codeSeconds ? 'Thử lại sau ' + timeLeft(codeSeconds) + '.' : undefined)} />}
    {step === 'password' && <PasswordInput label="Mật khẩu mới" value={password}
      onChange={value => { setPassword(value); clear(); }} disabled={pending}
      hint="Từ 15 đến 128 ký tự." error={fieldError} />}
    {notice && <Text accessibilityLiveRegion="polite" style={notice.error ? styles.alert : styles.success}>{notice.message}</Text>}
    <Button title={pending ? 'Đang xử lý…' : action} tone="primary"
      onPress={step === 'email' ? sendCode : step === 'code' ? confirmCode : savePassword}
      disabled={pending || (step === 'email' && resendSeconds > 0) || (step === 'code' && codeSeconds > 0)} />
    {step === 'code' && <Resend seconds={resendSeconds} pending={pending} onPress={sendCode} />}
  </IdentityLayout>;
}
