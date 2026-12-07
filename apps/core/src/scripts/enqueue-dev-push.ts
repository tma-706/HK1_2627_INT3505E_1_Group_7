import pg from 'pg';
import { uuid } from '../modules/profile/http.js';
import { enqueuePush } from '../modules/push/outbox.js';

const [, , recipientId, eventId, ...extra] = process.argv;
if (process.env.LF_ALLOW_DEV_PUSH !== '1' || !recipientId || !eventId
  || !uuid.test(recipientId) || !uuid.test(eventId) || extra.length) {
  throw new Error('Development only: set LF_ALLOW_DEV_PUSH=1 and pass recipient UUID and stable event UUID');
}

const db = new pg.Client({ connectionTimeoutMillis: 3000, statement_timeout: 3000 });
try {
  await db.connect();
  const recipient = await db.query(`SELECT 1 FROM public.identity_accounts
    WHERE account_id = $1 AND verified_at IS NOT NULL`, [recipientId]);
  if (!recipient.rowCount) throw new Error('Use a verified development account');
  await enqueuePush(db, { recipientId, eventId, type: 'developmentTest' });
  console.log('Development push event recorded:', eventId);
} catch {
  console.error('Development push event could not be recorded. Check the database and test account.');
  process.exitCode = 1;
} finally {
  await db.end();
}
