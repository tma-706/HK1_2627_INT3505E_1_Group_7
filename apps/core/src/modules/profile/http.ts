import type { FastifyReply } from 'fastify';

export const api = '/api/v1';
export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function invalidPathParameter(params: unknown) {
  return Object.values((params ?? {}) as Record<string, string>)
    .some(value => /[\x00-\x1f\x7f]/.test(value));
}

const problems = {
  400: ['invalid-request', 'Tham số hoặc dữ liệu gửi lên không hợp lệ.'],
  401: ['session-invalid', 'Phiên Bearer không còn hợp lệ hoặc bị thiếu.'],
  403: ['forbidden', 'Không đủ điều kiện thực hiện thao tác.'],
  404: ['resource-not-found', 'Tài nguyên không tồn tại hoặc nằm ngoài phạm vi người gọi được xem.'],
  409: ['state-conflict', 'Trạng thái hoặc dữ liệu hiện hành xung đột với thao tác.'],
  422: ['business-rule-violation', 'Dữ liệu không đạt điều kiện nghiệp vụ của thao tác.'],
  429: ['password-change-temporarily-locked', 'Thao tác đổi mật khẩu bị khóa tạm thời.'],
  503: ['service-unavailable', 'Dịch vụ hoặc phụ thuộc tạm thời không khả dụng.'],
} as const;

type FieldError = { field: string; code: string; message: string };
type Status = keyof typeof problems;

export function problem(reply: FastifyReply, status: Status, error?: FieldError, slugOverride?: string) {
  const [defaultSlug, defaultTitle] = problems[status];
  const slug = slugOverride ?? defaultSlug;
  const title = slug === 'claim-attempt-limit' ? 'Đã đạt hạn mức gửi yêu cầu nhận đồ.' : defaultTitle;
  if (status === 401) reply.header('WWW-Authenticate', 'Bearer');
  return reply.code(status).type('application/problem+json').send({
    type: 'urn:campus-lost-found:problem:' + slug, title, status,
    code: slug.toUpperCase().replaceAll('-', '_'), ...(error ? { errors: [error] } : {}),
  });
}

export function bearer(header: string | undefined) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
}

export function sessionProblem(reply: FastifyReply, status: 'invalidSession' | 'forbidden') {
  return problem(reply, status === 'invalidSession' ? 401 : 403);
}

export function avatarUrl(origin: string, id: string) {
  return `${origin}${api}/avatars/${id}`;
}
