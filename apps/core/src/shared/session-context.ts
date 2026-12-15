import type { PoolClient } from 'pg';

export type SessionContext = {
  client: PoolClient;
  accountId: string;
  expiresAt: Date;
  at: Date;
};

export interface SessionAccess {
  withSession<T>(
    token: string | undefined, write: boolean,
    operation: (client: PoolClient, account: { account_id: string }, session: { expires_at: Date }, at: Date) => Promise<T>,
  ): Promise<{ status: 'allowed'; value: T } | { status: 'invalidSession' | 'forbidden' }>;
}
