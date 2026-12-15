import type { FastifyInstance, FastifyReply } from 'fastify';
import { isRegistrationPassword, isVerificationToken, normalizeEmail } from './policy.js';
import type { IdentityService } from './service.js';

const api = '/api/v1';
const problems = {
  invalid: [400, 'invalid-request', 'INVALID_REQUEST', 'Tham số hoặc dữ liệu gửi lên không hợp lệ.'],
  missing: [404, 'resource-not-found', 'RESOURCE_NOT_FOUND', 'Tài nguyên không tồn tại hoặc nằm ngoài phạm vi người gọi được xem.'],
  gone: [410, 'link-no-longer-valid', 'LINK_NO_LONGER_VALID', 'Liên kết đã hết hạn hoặc đã được dùng. Hãy yêu cầu liên kết mới.'],
  limited: [429, 'verification-resend-limit', 'VERIFICATION_RESEND_LIMIT', 'Đã đạt hạn mức gửi lại.'],
  resetLimited: [429, 'password-reset-resend-limit', 'PASSWORD_RESET_RESEND_LIMIT', 'Đã đạt hạn mức gửi lại.'],
  otpLimited: [429, 'email-otp-attempt-limit', 'EMAIL_OTP_ATTEMPT_LIMIT', 'Đã đạt giới hạn thử mã email.'],
  invalidCredentials: [401, 'invalid-credentials', 'INVALID_CREDENTIALS', 'Thông tin đăng nhập không hợp lệ.'],
  invalidSession: [401, 'session-invalid', 'SESSION_INVALID', 'Phiên Bearer không còn hợp lệ hoặc bị thiếu.'],
  forbidden: [403, 'forbidden', 'FORBIDDEN', 'Không đủ điều kiện thực hiện thao tác.'],
  emailVerificationRequired: [403, 'email-verification-required', 'EMAIL_VERIFICATION_REQUIRED', 'Cần xác thực email.'],
  locked: [429, 'login-temporarily-locked', 'LOGIN_TEMPORARILY_LOCKED', 'Đăng nhập tạm thời bị khóa.'],
  unavailable: [503, 'service-unavailable', 'SERVICE_UNAVAILABLE', 'Dịch vụ hoặc phụ thuộc tạm thời không khả dụng.'],
} as const;

function problem(reply: FastifyReply, key: keyof typeof problems) {
  const [status, type, code, title] = problems[key];
  if (key === 'invalidSession') reply.header('WWW-Authenticate', 'Bearer');
  return reply.code(status).type('application/problem+json').send({
    type: `urn:campus-lost-found:problem:${type}`, status, code, title,
  });
}

export function fields<T extends string>(value: unknown, expected: readonly T[]) {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== expected.length || !expected.every(key => Object.hasOwn(value, key))) return null;
  return value as Record<T, unknown>;
}

function accepted(reply: FastifyReply, receipt: { requestId: string }) {
  return reply.code(202).header('Location', `${api}/email-request-status/${receipt.requestId}`).send(receipt);
}

function codeResult(reply: FastifyReply, result: 'completed' | 'invalid' | { retryAfter: number }) {
  if (result === 'completed') return reply.code(204).send();
  if (result === 'invalid') return problem(reply, 'invalid');
  return problem(reply.header('Retry-After', String(result.retryAfter)), 'otpLimited');
}

function isEmailCode(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export async function registerIdentityRoutes(app: FastifyInstance, identity: IdentityService) {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return problem(reply, 'invalid');
    request.log.error('Identity operation did not complete');
    return problem(reply, 'unavailable');
  });

  app.post(`${api}/accounts`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const input = fields(request.body, ['email', 'password']);
    const email = normalizeEmail(input?.email);
    if (!email || !isRegistrationPassword(input?.password)) return problem(reply, 'invalid');
    return accepted(reply, await identity.register(email, input.password));
  });

  app.get<{ Params: { requestId: string } }>(`${api}/email-request-status/:requestId`, async (request, reply) => {
    const receipt = await identity.getReceipt(request.params.requestId);
    return receipt ? reply.send(receipt) : problem(reply, 'missing');
  });

  app.post(`${api}/email-verifications`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const input = fields(request.body, ['email', 'code']);
    if (input) {
      const email = normalizeEmail(input.email);
      if (!email || !isEmailCode(input.code)) return problem(reply, 'invalid');
      return codeResult(reply, await identity.verifyCode(email, input.code));
    }
    const token = fields(request.body, ['token'])?.token;
    if (!isVerificationToken(token)) return problem(reply, 'invalid');
    const result = await identity.verify(token);
    if (result === 'verified') return reply.code(204).send();
    return problem(reply, result);
  });

  app.post(`${api}/email-verification-requests`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const email = normalizeEmail(fields(request.body, ['email'])?.email);
    if (!email) return problem(reply, 'invalid');
    const result = await identity.resend(email);
    if ('retryAfter' in result) {
      reply.header('Retry-After', String(result.retryAfter));
      return problem(reply, 'limited');
    }
    return accepted(reply, result.receipt);
  });

  app.post(`${api}/password-reset-requests`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const email = normalizeEmail(fields(request.body, ['email'])?.email);
    if (!email) return problem(reply, 'invalid');
    const result = await identity.requestPasswordReset(email);
    if ('retryAfter' in result) {
      reply.header('Retry-After', String(result.retryAfter));
      return problem(reply, 'resetLimited');
    }
    return accepted(reply, result.receipt);
  });

  app.post(`${api}/password-reset-verifications`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const input = fields(request.body, ['email', 'code']);
    const email = normalizeEmail(input?.email);
    if (!email || !isEmailCode(input?.code)) return problem(reply, 'invalid');
    const result = await identity.confirmResetCode(email, input.code);
    if (typeof result === 'object' && 'token' in result) return reply.send(result);
    return codeResult(reply, result);
  });

  app.post(`${api}/password-resets`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const codeInput = fields(request.body, ['email', 'code', 'newPassword']);
    if (codeInput) {
      const email = normalizeEmail(codeInput.email);
      if (!email || !isEmailCode(codeInput.code) || !isRegistrationPassword(codeInput.newPassword)) {
        return problem(reply, 'invalid');
      }
      return codeResult(reply, await identity.resetWithCode(email, codeInput.code, codeInput.newPassword));
    }
    const input = fields(request.body, ['token', 'newPassword']);
    if (!isVerificationToken(input?.token) || !isRegistrationPassword(input?.newPassword)) {
      return problem(reply, 'invalid');
    }
    const result = await identity.resetPassword(input.token, input.newPassword);
    if (result === 'reset') return reply.code(204).send();
    return problem(reply, result);
  });

  app.post(`${api}/auth/sessions`, { bodyLimit: 8 * 1024 }, async (request, reply) => {
    const input = fields(request.body, ['email', 'password']);
    const email = normalizeEmail(input?.email);
    const password = input?.password;
    if (!email || typeof password !== 'string' || password.length === 0) return problem(reply, 'invalid');
    const result = await identity.createPasswordSession(email, password);
    if (result.status === 'created') return reply.send(result.session);
    if (result.status === 'locked') reply.header('Retry-After', String(result.retryAfter));
    return problem(reply, result.status);
  });

  for (const method of ['GET', 'DELETE'] as const) {
    app.route({
      method,
      url: `${api}/auth/sessions/current`,
      handler: async (request, reply) => {
        const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
        if (!token) return problem(reply, 'invalidSession');
        const result = method === 'GET' ? await identity.getCurrentSession(token) : await identity.revokeCurrentSession(token);
        if (result.status === 'current') return reply.send(result.session);
        if (result.status === 'revoked') return reply.code(204).send();
        return problem(reply, result.status);
      },
    });
  }
}
