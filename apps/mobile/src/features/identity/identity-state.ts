export type IdentityScreenName = keyof typeof headings;
export type Feedback = { kind: 'invalid' | 'retry' | 'forbidden' | 'credentials' | 'success'; message: string };
export const headings = { register: 'Đăng ký', login: 'Đăng nhập', verifyEmail: 'Xác thực email' };
