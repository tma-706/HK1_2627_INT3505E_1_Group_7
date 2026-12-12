import type { PoolClient } from 'pg';

export type SessionContext = {
  client: PoolClient;
  accountId: string;
  expiresAt: Date;
  at: Date;
};
