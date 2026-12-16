export const verificationMinutes = 15;
export const passwordResetMinutes = 30;
export const resendWindowMs = 15 * 60_000;
export const maxResends = 3;

const localPart = /^[a-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/i;
const domainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  const parts = email.split('@');
  if (email.length > 254 || parts.length !== 2) return null;
  const [local, domain] = parts;
  if (local.length > 64 || !localPart.test(local) || !domain.split('.').every(label => domainLabel.test(label))) {
    return null;
  }
  return email;
}

export function isRegistrationPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const length = [...value].length;
  return length >= 15 && length <= 128;
}

export function isVerificationToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
}

export type AccountRow = { account_id: string; verified_at: Date | null };
export type LoginWindow = { failures: Date[]; locked_until: Date | null };
export type LoginAccount = AccountRow & { moderation_until: Date | number | null };

export function canUseSession(account: Pick<LoginAccount, 'verified_at' | 'moderation_until'>, at: Date) {
  return Boolean(account.verified_at) && (account.moderation_until === null || +account.moderation_until <= +at);
}
