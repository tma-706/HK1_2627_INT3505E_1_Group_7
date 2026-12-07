import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { emailVerificationToken, login, register, requestVerificationEmail, revoke, verifyAccountEmail, type LocalSession,  } from './identity-api';
import { gatewayReadTimeoutMs } from '../../api/gateway';
import { clearStagingSession, saveStagingSession } from './staging-session';

export type AuthRoute = 'register' | 'verified' | 'login' | 'admin' | 'checkEmail' | 'verifyEmail' | 'resendEmail';
type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };

export function useAuthFlow(screen: string, setRoute: (next: AuthRoute) => void,
  onSignedIn: (session: LocalSession) => void) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const verificationToken = useRef<string>(undefined);
  const [feedback, setFeedback] = useState<Feedback>();
  const [verificationLink, setVerificationLink] = useState('');
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const remaining = Math.max(0, Math.ceil(((loginRetryByEmail[normalizedEmail] ?? 0) - now) / 1000));

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }, []);

  const reset = useCallback((next: string) => {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    setPassword('');
    setNow(Date.now());
    if (next !== 'verifyEmail') {
      verificationToken.current = undefined;
      setVerificationLink('');
    }
  }, [cancel]);

  const navigate = useCallback((next: AuthRoute) => {
    reset(next);
    setRoute(next);
  }, [reset, setRoute]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), gatewayReadTimeoutMs);
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch {
      if (active.current === controller) {
        setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả. Vui lòng thử lại.' });
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }, []);

  useEffect(() => () => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
  }, []);

  const cooling = screen === 'login' && remaining > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling]);

  const confirmEmail = useCallback((pastedLink?: string) => {
    const token = verificationToken.current ?? (pastedLink && emailVerificationToken(pastedLink));
    if (!token) {
      setFeedback({ kind: 'invalid', message: 'Hãy dán toàn bộ liên kết xác thực từ email.' });
      return;
    }
    void run(signal => verifyAccountEmail({ token }, signal), response => {
      if (response.status === 204) navigate('verified');
      else if (response.status === 400 || response.status === 410) {
        verificationToken.current = undefined;
        setVerificationLink('');
        setFeedback({ kind: 'expired', message: 'Liên kết không còn hiệu lực. Bạn có thể yêu cầu gửi lại email.' });
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Vui lòng thử lại.' });
    });
  }, [navigate, run]);

  useEffect(() => {
    let listening = true;
    let receivedLink = false;
    const openVerification = (url: string | null | undefined) => {
      const token = url && emailVerificationToken(url);
      if (!listening || !token || token === verificationToken.current) return;
      receivedLink = true;
      navigate('verifyEmail');
      verificationToken.current = token;
      confirmEmail();
    };
    const sub = Linking.addEventListener('url', ({ url }) => openVerification(url));
    void Linking.getInitialURL().then(url => {
      if (!receivedLink) openVerification(url);
    }).catch(() => undefined);
    return () => {
      listening = false;
      sub.remove();
    };
  }, [confirmEmail, navigate]);

  function edit(field: 'email' | 'password', value: string) {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    if (field === 'email') {
      setEmail(value);
      setNow(Date.now());
    } else setPassword(value);
  }

  function submitForm(earlyLoginRetry = false) {
    if (active.current || (cooling && !earlyLoginRetry)) return;
    const registration = screen === 'register';
    const resending = screen === 'resendEmail';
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
          onSignedIn(issued);
        } else if (response.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 900) {
          const receivedAt = Date.now();
          setNow(receivedAt);
          setLoginRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + retryAfter * 1000 }));
        } else if (response.status === 403) {
          setFeedback({ kind: 'forbidden', message: 'Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.' });
        } else if (response.status === 401) {
          setFeedback({ kind: 'credentials', message: 'Email hoặc mật khẩu không đúng.' });
        } else if (response.status === 400) {
          setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa nhận được kết quả đăng nhập. Bạn có thể thử lại.' });
      });
      return;
    }
    if (resending) {
      void run(signal => requestVerificationEmail({ email: normalizedEmail }, signal), response => {
        if (response.status === 202) navigate('checkEmail');
        else if (response.status === 429) {
          const delay = Number(response.headers.get('Retry-After'));
          setFeedback({ kind: 'retry', message: Number.isSafeInteger(delay) && delay > 0
            ? `Bạn có thể gửi lại sau ${delay} giây.` : 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.' });
        } else if (response.status === 400) {
          setInvalidField('email');
          setFeedback({ kind: 'invalid', message: 'Hãy nhập địa chỉ email hợp lệ.' });
        } else setFeedback({ kind: 'retry', message: 'Chưa gửi được yêu cầu. Vui lòng thử lại.' });
      });
      return;
    }
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (response.status === 202) {
        navigate('checkEmail');
      } else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
      } else setFeedback({ kind: 'retry', message: 'Tạm thời chưa xử lý được yêu cầu. Vui lòng thử lại.' });
    });
  }

  function signOut(session: LocalSession, onSignedOut: () => void) {
    void run(async signal => {
      const response = await revoke(session.accessToken, signal);
      if (!signal.aborted && (response.status === 204 || response.status === 401)) await clearStagingSession();
      return response;
    }, response => {
      if (response.status === 204 || response.status === 401) {
        onSignedOut();
      } else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  return { email, password, feedback, verificationLink, pending, invalidField, remaining, cooling,
    reset, edit, setVerificationLink, confirmEmail, submitForm, signOut };
}
