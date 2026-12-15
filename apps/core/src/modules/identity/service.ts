import type { Pool } from 'pg';
import { createEmailCodes } from './email-codes.js';
import { createPasswordReset } from './password-reset.js';
import { createRegistration } from './registration.js';
import { createSessions } from './sessions.js';

export function createIdentityService(db: Pool, outboxKey: Buffer, now = () => new Date()) {
  const codes = createEmailCodes(db, outboxKey, now);
  return {
    ...createSessions(db, now),
    ...createRegistration(db, now, codes),
    ...createPasswordReset(db, now, codes),
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;
