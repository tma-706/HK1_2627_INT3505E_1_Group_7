import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { login, register, resend, revoke, verify } from './identity-api';
import { readVerificationToken } from './verification-link';
import type { PasswordSession } from './identity-api.generated';

const authRoutes = ['register', 'verified', 'login', 'admin', 'checkMail', 'verify', 'resend'] as const;

export type AuthRoute = typeof authRoutes[number];

export function isAuthRoute(screen: string): screen is AuthRoute {
  return authRoutes.some(route => route === screen);
}

type Feedback = { kind: 'invalid' | 'expired' | 'retry' | 'forbidden' | 'credentials'; message: string };

export function useAuthFlow(screen: AuthRoute | undefined, setRoute: (screen: AuthRoute) => void,
  onSignedIn: (session: PasswordSession) => void) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const [pending, setPending] = useState(false);
  const [invalidField, setInvalidField] = useState<'email' | 'password'>();
  const [loginRetryByEmail, setLoginRetryByEmail] = useState<Record<string, number>>({});
  const [mailRetryByEmail, setMailRetryByEmail] = useState<Record<string, number>>({});
  const [verificationLink, setVerificationLink] = useState('');
  const [verificationToken, setVerificationToken] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const normalizedEmail = email.trim().toLowerCase();
  const retryByEmail = screen === 'resend' ? mailRetryByEmail : loginRetryByEmail;
  const remaining = Math.max(0, Math.ceil(((retryByEmail[normalizedEmail] ?? 0) - now) / 1000));

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }, []);

  const reset = useCallback(() => {
    cancel();
    setFeedback(undefined);
    setInvalidField(undefined);
    setPassword('');
    setVerificationLink('');
    setVerificationToken(undefined);
    setNow(Date.now());
  }, [cancel]);

  const navigate = useCallback((next: AuthRoute) => {
    reset();
    setRoute(next);
  }, [reset, setRoute]);

  const run = useCallback(async <T,>(operation: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFeedback(undefined);
    setPending(true);
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await operation(controller.signal);
      if (controller.signal.aborted) throw new Error('Request aborted.');
      if (active.current === controller) receive(response);
    } catch {
      if (active.current === controller) {
        setFeedback({ kind: 'retry', message: 'Chưa nhận được phản hồi từ máy chủ. Hãy kiểm tra kết nối rồi thử lại.' });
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

  const cooling = (screen === 'login' || screen === 'resend') && remaining > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooling]);

  useEffect(() => {
    let mounted = true;
    let liveLinkReceived = false;
    function openVerification(url: string) {
      const token = readVerificationToken(url);
      if (!token || !mounted) return;
      navigate('verify');
      setVerificationToken(token);
    }
    const subscription = Linking.addEventListener('url', ({ url }) => {
      liveLinkReceived = true;
      openVerification(url);
    });
    void Linking.getInitialURL().then(url => {
      if (url && !liveLinkReceived) openVerification(url);
    }).catch(() => undefined);
    return () => { mounted = false; subscription.remove(); };
  }, [navigate]);

  function submitVerification() {
    const token = verificationToken ?? readVerificationToken(verificationLink);
    if (!token) {
      setFeedback({ kind: 'invalid', message: 'Hãy dán liên kết xác thực đầy đủ từ email.' });
      return;
    }
    void run(signal => verify({ token }, signal), response => {
      if (response.status === 204) navigate('verified');
      else if (response.status === 410 || response.status === 400) {
        setVerificationToken(undefined);
        setVerificationLink('');
        setFeedback({ kind: 'expired', message: 'Liên kết đã hết hạn, đã được dùng hoặc không hợp lệ. Bạn có thể yêu cầu gửi lại.' });
      } else setFeedback({ kind: 'retry', message: 'Chưa xác thực được email. Vui lòng thử lại.' });
    });
  }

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
    if (screen === 'resend') {
      void run(signal => resend({ email: normalizedEmail }, signal), response => {
        if (response.status === 202) navigate('checkMail');
        else if (response.status === 429) {
          const seconds = Number(response.headers.get('Retry-After'));
          if (Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 900) {
            const receivedAt = Date.now();
            setNow(receivedAt);
            setMailRetryByEmail(previous => ({ ...previous, [normalizedEmail]: receivedAt + seconds * 1000 }));
          } else setFeedback({ kind: 'retry', message: 'Đã đạt giới hạn gửi lại. Vui lòng thử sau.' });
        } else setFeedback({ kind: response.status === 400 ? 'invalid' : 'retry',
          message: response.status === 400 ? 'Hãy kiểm tra địa chỉ email.' : 'Chưa gửi được yêu cầu. Vui lòng thử lại.' });
      });
      return;
    }
    if (screen === 'login') {
      void run(signal => login({ email: normalizedEmail, password }, signal), result => {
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
    void run(signal => register({ email: normalizedEmail, password }, signal), response => {
      if (response.status === 202) navigate('checkMail');
      else if (response.status === 400) {
        setFeedback({ kind: 'invalid', message: 'Vui lòng kiểm tra dữ liệu đã nhập.' });
      } else setFeedback({ kind: 'retry', message: 'Tạm thời chưa xử lý được yêu cầu. Vui lòng thử lại.' });
    });
  }

  function signOut(session: PasswordSession, onSignedOut: () => void) {
    void run(signal => revoke(session.accessToken, signal), response => {
      if (response.status === 204 || response.status === 401) onSignedOut();
      else setFeedback({ kind: 'retry', message: 'Chưa đăng xuất được. Bạn có thể thử lại.' });
    });
  }

  return { email, password, feedback, pending, invalidField, remaining, cooling, verificationLink, verificationToken,
    edit, reset, setVerificationLink, signOut, submitForm, submitVerification };
}
