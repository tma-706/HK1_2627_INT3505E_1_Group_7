import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayReadTimeoutMs } from '../../shared/api/gateway';
import { continueWithGoogle, GoogleRequestError, registerGoogleAccount, selectGoogle, type GooglePreview } from './google-api';
import {
  login, register, requestVerificationEmail, revoke, verifyAccountEmail, type LocalSession,
} from './identity-api';
import { retryDeadline } from './identity-retry';
import type { Feedback, IdentityScreenName } from './identity-state';
import { clearStagingSession, saveStagingSession } from './staging-session';

export function useIdentityFlow({ screen, onNavigate, onSignedIn }: {
  screen?: IdentityScreenName;
  onNavigate: (screen: IdentityScreenName) => void;
  onSignedIn: (session: LocalSession) => void;
}) {
  const [email, setEmail] = useState('');
  const [googlePreview, setGooglePreview] = useState<GooglePreview>();
  const [googleMessage, setGoogleMessage] = useState<string>();
  const [googleWaiting, setGoogleWaiting] = useState(false);
  const [googleRetryAt, setGoogleRetryAt] = useState(0);
  const [password, setPassword] = useState('');
  const verificationOrigin = useRef<'login' | 'register'>('register');
  const [resetFlow, setResetFlow] = useState(false);
  const [resendDeadlines, setResendDeadlines] = useState<Record<string, number>>({});
  const [codeDeadlines, setCodeDeadlines] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState<Feedback>();
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password' | 'code'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const secondsLeft = (deadlines: Record<string, number>) => Math.max(0, Math.ceil(((deadlines[normalizedEmail] ?? 0) - now) / 1000));
  const remaining = screen === 'verifyEmail' ? secondsLeft(codeDeadlines) : secondsLeft(loginRetryByEmail);
  const resendSeconds = screen === 'verifyEmail' ? secondsLeft(resendDeadlines) : 0;

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setGoogleWaiting(false);
  }, []);

  const resetForNavigation = useCallback(() => {
    cancel();
    setFeedback(undefined);
    setGooglePreview(undefined);
    setGoogleMessage(undefined);
    setInvalidField(undefined);
    setPassword('');
    setCode('');
    setResetFlow(false);
    setNow(Date.now());
  }, [cancel]);

  const navigate = useCallback((next: IdentityScreenName) => {
    resetForNavigation();
    onNavigate(next);
  }, [onNavigate, resetForNavigation]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void, failed?: (error: unknown) => void, manageTimeout = true) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = manageTimeout ? setTimeout(() => controller.abort(), gatewayReadTimeoutMs) : undefined;
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch (error) {
      if (active.current === controller) {
        if (failed) failed(error);
        else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả. Vui lòng thử lại.' });
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setPending(false);
        setGoogleWaiting(false);
      }
    }
  }, []);

  useEffect(() => () => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
  }, []);

  const googleSeconds = Math.max(0, Math.ceil((googleRetryAt - now) / 1000));
  const cooling = remaining > 0 || resendSeconds > 0 || googleSeconds > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling]);

  function editCode(value: string) {
    setInvalidField(undefined);
    setFeedback(undefined);
    setCode(value);
  }

  function confirmEmail() {
    if (remaining) return;
    if (!/^[0-9]{6}$/.test(code)) {
      setInvalidField('code');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập đủ 6 chữ số.' });
      return;
    }
    setInvalidField(undefined);
    void run(signal => verifyAccountEmail({ email: normalizedEmail, code }, signal), response => {
      if (response.status === 204) {
        navigate('login');
        setFeedback({ kind: 'success', message: 'Email đã xác thực.' });
      }
      else if (response.status === 400) {
        setInvalidField('code');
        setFeedback({ kind: 'invalid', message: 'Mã sai hoặc đã hết hạn.' });
      } else if (response.status === 429) {
        setNow(Date.now());
        setCodeDeadlines(previous => ({ ...previous, [normalizedEmail]: retryDeadline(response) }));
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Vui lòng thử lại.' });
    });
  }

  function resendCode() {
    if (resendSeconds) return;
    setInvalidField(undefined);
    void run(signal => requestVerificationEmail({ email: normalizedEmail }, signal), response => {
      if (response.status === 202) {
        setCode('');
        setFeedback({ kind: 'success', message: 'Đã tiếp nhận yêu cầu gửi lại.' });
      } else if (response.status === 429) {
        setNow(Date.now());
        setResendDeadlines(previous => ({ ...previous, [normalizedEmail]: retryDeadline(response) }));
      } else setFeedback({ kind: 'retry', message: 'Chưa gửi được yêu cầu. Vui lòng thử lại.' });
    });
  }

  function openPasswordReset() {
    navigate('login');
    setResetFlow(true);
  }

  const closePasswordReset = useCallback((address: string, success?: boolean) => {
    setEmail(address);
    navigate('login');
    if (success) setFeedback({ kind: 'success', message: 'Đã đổi mật khẩu.' });
  }, [navigate]);

  function edit(field: 'email' | 'password', value: string) {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    if (field === 'email') {
      setEmail(value);
      setCode('');
      setNow(Date.now());
    } else setPassword(value);
  }

  function completeSignIn(session: LocalSession) {
    resetForNavigation();
    onSignedIn(session);
  }

  function googleFailed(error: unknown, confirming = false) {
    if (confirming) setGooglePreview(undefined);
    if (error instanceof GoogleRequestError) {
      if (error.code === 'GOOGLE_ALREADY_REGISTERED') {
        return setGoogleMessage('Tài khoản đã được tạo. Bấm Tiếp tục với Google để đăng nhập.');
      }
      if (error.code === 'GOOGLE_EMAIL_NOT_ELIGIBLE') {
        return setGoogleMessage('Hãy chọn Google khác hoặc đăng ký bằng email và mật khẩu.');
      }
      if (error.retryAfter) {
        const at = Date.now();
        setNow(at);
        setGoogleRetryAt(at + Math.min(error.retryAfter, 900) * 1000);
        return;
      }
      if (error.status === 400) return setGoogleMessage('Lượt xác thực đã hết hiệu lực. Hãy chọn lại Google.');
      if (error.status === 403) return setGoogleMessage('Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.');
    }
    if (confirming) {
      return setGoogleMessage('Chưa nhận được kết quả tạo tài khoản. Bấm Tiếp tục với Google để kiểm tra.');
    }
    setGoogleMessage('Chưa thể tiếp tục bằng Google. Bạn có thể thử lại.');
  }

  function startGoogle() {
    if (active.current || googleSeconds || screen !== 'login') return;
    setGoogleMessage(undefined);
    setGoogleWaiting(true);
    void run(async signal => {
      const selected = await selectGoogle(signal);
      if (!selected || signal.aborted) return;
      const result = await continueWithGoogle(selected, signal);
      if (result.status === 'signedIn') await saveStagingSession(result.session, signal);
      return result;
    }, result => {
      if (result?.status === 'confirmationRequired') {
        setPassword('');
        setGooglePreview({ confirmation: result.confirmation, email: result.email });
      }
      if (result?.status === 'signedIn') completeSignIn(result.session);
    }, googleFailed, false);
  }

  function confirmGoogle() {
    if (!googlePreview || active.current) return;
    void run(async signal => {
      const issued = await registerGoogleAccount({ confirmation: googlePreview.confirmation }, signal);
      await saveStagingSession(issued, signal);
      return issued;
    }, completeSignIn, error => googleFailed(error, true));
  }

  function cancelGooglePreview() {
    cancel();
    setGooglePreview(undefined);
  }

  function submitForm() {
    if (!screen || active.current || (screen !== 'register' && remaining > 0)) return;
    if (screen === 'verifyEmail') return confirmEmail();
    const registration = screen === 'register';
    if (!/^[^\s@]+@[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      setInvalidField('email');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập địa chỉ email hợp lệ.' });
      return;
    }
    const passwordLength = [...password].length;
    if (registration && (passwordLength < 15 || passwordLength > 128)) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Mật khẩu cần có từ 15 đến 128 ký tự.' });
      return;
    }
    if (screen === 'login' && !password) {
      setInvalidField('password');
      setFeedback({ kind: 'invalid', message: 'Hãy nhập mật khẩu.' });
      return;
    }
    setInvalidField(undefined);
    if (screen === 'login') {
      void run(async signal => {
        const result = await login({ email: normalizedEmail, password }, signal);
        if (result.session) await saveStagingSession(result.session, signal);
        return result;
      }, result => {
        const { response, retryAfter, session: issued } = result;
        if (issued) {
          setLoginRetryByEmail(previous => {
            const next = { ...previous };
            delete next[normalizedEmail];
            return next;
          });
          completeSignIn(issued);
        } else if (response.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 900) {
          const receivedAt = Date.now();
          setNow(receivedAt);
          setLoginRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + retryAfter * 1000 }));
        } else if (result.needsVerification) {
          verificationOrigin.current = 'login';
          navigate('verifyEmail');
        } else if (response.status === 403) {
          setFeedback({ kind: 'forbidden', message: 'Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.' });
        } else if (response.status === 401) {
          setInvalidField('password');
          setFeedback({ kind: 'credentials', message: 'Email hoặc mật khẩu không đúng.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả đăng nhập. Bạn có thể thử lại.' });
      });
      return;
    }
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (response.status === 202) {
        verificationOrigin.current = 'register';
        navigate('verifyEmail');
      } else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
      } else setFeedback({ kind: 'retry', message: 'Tạm thời chưa xử lý được yêu cầu. Vui lòng thử lại.' });
    });
  }

  function logout(token: string, onSignedOut: () => void) {
    void run(async signal => {
      const response = await revoke(token, signal);
      if (!signal.aborted && (response.status === 204 || response.status === 401)) await clearStagingSession();
      return response;
    }, response => {
      if (response.status === 204 || response.status === 401) onSignedOut();
      else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  return {
    email, password, code, pending, invalidField, feedback, remaining, resendSeconds, resetFlow,
    googlePreview, googleMessage, googleWaiting, googleSeconds,
    resetForNavigation, edit, editCode, submitForm, resendCode, openPasswordReset, closePasswordReset,
    startGoogle, confirmGoogle, cancelGooglePreview, logout,
    backFromVerification: () => navigate(verificationOrigin.current),
  };
}
