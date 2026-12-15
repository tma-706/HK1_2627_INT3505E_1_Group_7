import pg, { type PoolConfig } from 'pg';

export function createDatabasePools(mediaEnabled: boolean) {
  const identityPassword = process.env.LF_IDENTITY_DB_PASSWORD;
  const identityUser = process.env.LF_IDENTITY_DB_USER;
  const ca = process.env.LF_PG_TLS_CA_PEM;
  if (process.env.RENDER === 'true' && (!ca || !identityPassword || !identityUser || !process.env.PGHOST ||
    !process.env.PGDATABASE || !process.env.PGUSER || !process.env.PGPASSWORD || identityUser === process.env.PGUSER)) {
    throw new Error('Render requires PostgreSQL TLS and distinct reader and identity credentials');
  }

  function poolConfig(statementTimeout: number, queryTimeout: number): PoolConfig {
    const local = { connectionTimeoutMillis: 1500, query_timeout: queryTimeout };
    if (!ca) return { ...local, statement_timeout: statementTimeout };
    return {
      connectionTimeoutMillis: 3000, query_timeout: queryTimeout, max: 4,
      ssl: { ca, rejectUnauthorized: true },
      // Session poolers can ignore startup parameters.
      onConnect: client => client.query('SELECT set_config($1, $2, false)', ['statement_timeout', String(statementTimeout)]),
    };
  }

  const db = new pg.Pool(poolConfig(1800, 2000));
  const identityDb = identityPassword ? new pg.Pool({
    ...poolConfig(2300, 2500),
    user: identityUser ?? 'core_identity', password: identityPassword,
  }) : undefined;

  const imageWorkerEnabled = process.env.LF_IMAGE_WORKER_ENABLED === '1';
  const imageWorkerUser = process.env.LF_IMAGE_WORKER_DB_USER;
  const imageWorkerPassword = process.env.LF_IMAGE_WORKER_DB_PASSWORD;
  if (imageWorkerEnabled && (!mediaEnabled || !identityDb || !imageWorkerUser || !imageWorkerPassword ||
    imageWorkerUser === (identityUser ?? 'core_identity') || imageWorkerUser === process.env.PGUSER)) {
    throw new Error('The image worker requires private storage and distinct PostgreSQL credentials');
  }
  const imageWorkerDb = imageWorkerEnabled ? new pg.Pool({
    ...poolConfig(2300, 2500),
    user: imageWorkerUser, password: imageWorkerPassword, max: 1,
  }) : undefined;
  return { db, identityDb, imageWorkerDb };
}
