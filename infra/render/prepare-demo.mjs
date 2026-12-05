import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { hashPassword, passwordMatches } from '../../apps/core/dist/modules/identity/credentials.js';
import { isRegistrationPassword } from '../../apps/core/dist/modules/identity/service.js';
import { publicSharePath } from '../../apps/core/dist/modules/posts/public-share.js';

const requireCore = createRequire(new URL('../../apps/core/package.json', import.meta.url));
const { Client } = requireCore('pg');

class FixtureError extends Error {}

async function prepareDemo() {
  const { LF_STAGING_FIXTURES, LF_DEMO_RUN, LF_PUBLIC_GATEWAY_ORIGIN, PGHOST, PGUSER, PGPASSWORD, PGDATABASE,
    PGSSLROOTCERT, PGSSLMODE } = process.env;
  if (LF_STAGING_FIXTURES !== '1' || !/^[a-z0-9][a-z0-9-]{0,23}$/.test(LF_DEMO_RUN ?? '')) {
    throw new FixtureError('Set LF_STAGING_FIXTURES=1 and LF_DEMO_RUN to a short unique rehearsal ID.');
  }
  if (!PGHOST || !PGUSER || !PGPASSWORD || !PGDATABASE) {
    throw new FixtureError('Set explicit staging admin connection variables PGHOST, PGUSER, PGPASSWORD and PGDATABASE.');
  }
  const local = PGHOST === '127.0.0.1' && PGSSLMODE === 'disable';
  if (!local && (PGSSLMODE !== 'verify-full' || !PGSSLROOTCERT)) {
    throw new FixtureError('Use PGSSLMODE=verify-full and PGSSLROOTCERT for staging PostgreSQL.');
  }
  const origin = URL.parse(LF_PUBLIC_GATEWAY_ORIGIN ?? '');
  if (!origin || origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
    throw new FixtureError('Set LF_PUBLIC_GATEWAY_ORIGIN to the public HTTPS origin.');
  }
  const people = [
    { alias: 'finder', name: 'Người nhặt thử nghiệm', password: process.env.LF_DEMO_FINDER_PASSWORD },
    { alias: 'claimant', name: 'Người nhận thử nghiệm', password: process.env.LF_DEMO_CLAIMANT_PASSWORD },
    { alias: 'outsider', name: 'Thành viên thử nghiệm', password: process.env.LF_DEMO_OUTSIDER_PASSWORD },
  ];
  if (people.some(person => !isRegistrationPassword(person.password)) ||
      new Set(people.map(person => person.password.normalize('NFC'))).size !== people.length) {
    throw new FixtureError('Set three distinct demo passwords of 15–128 characters.');
  }

  const passwords = await Promise.all(people.map(person => hashPassword(person.password)));
  const client = new Client({
    connectionTimeoutMillis: 10_000,
    ssl: local ? false : { rejectUnauthorized: true, ca: readFileSync(PGSSLROOTCERT, 'utf8') },
  });
  const postId = `demo-${LF_DEMO_RUN}-found`;
  const title = `Móc khóa vải tại thư viện (${LF_DEMO_RUN})`;
  const question = 'Móc khóa có hình gì và có chi tiết nào dễ nhận ra?';
  const emails = people.map(person => `${person.alias}.${LF_DEMO_RUN}@campus-demo.invalid`);

  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [postId]);
    const ids = [];
    for (const [index, person] of people.entries()) {
      const email = emails[index];
      await client.query(`INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at)
        VALUES ($1, $2, $3, now()) ON CONFLICT (email_normalized) DO NOTHING`, [randomUUID(), email, passwords[index]]);
      const { rows: [account] } = await client.query(`SELECT account_id, password_hash,
        verified_at IS NOT NULL AND role = 'member' AND (moderation_until IS NULL OR moderation_until <= now()) AS active
        FROM public.identity_accounts WHERE email_normalized = $1`, [email]);
      if (!account?.active || !await passwordMatches(person.password, account.password_hash)) {
        throw new FixtureError(`Demo account is unavailable or uses a different password: ${email}`);
      }
      ids.push(account.account_id);
      await client.query(`INSERT INTO public.personal_profiles (account_id, display_name)
        VALUES ($1, $2) ON CONFLICT (account_id) DO NOTHING`, [account.account_id, person.name]);
    }

    const { rowCount: created } = await client.query(`INSERT INTO public.posts
      (post_id, type, title, description, category_id, area_id, occurred_at, published_at, status, visibility,
        author_display_name, author_account_id, share_url, custody, public_location_label)
      VALUES ($1, 'found', $2, 'Nhặt được một móc khóa vải. Chủ nhân hãy mô tả chi tiết để nhận lại.',
        'keys', 'vnu-xuan-thuy', now() - interval '10 minutes', now(), 'open', 'visible',
        $3, $4, $5, 'heldByFinder', 'Thư viện')
      ON CONFLICT (post_id) DO NOTHING`, [postId, title, people[0].name, ids[0], origin.origin + publicSharePath(postId)]);
    if (created) {
      await client.query(`INSERT INTO public.published_verification_questions (post_id, position, question_id, text)
        VALUES ($1, 1, $2, $3)`, [postId, randomUUID(), question]);
      await client.query(`INSERT INTO public.published_post_search_areas (post_id, subarea_id)
        VALUES ($1, 'xuan-thuy-library')`, [postId]);
    }
    const { rows: [post] } = await client.query(`SELECT post_id FROM public.posts p
      WHERE post_id = $1 AND author_account_id = $2 AND type = 'found' AND title = $3 AND status = 'open'
        AND visibility = 'visible' AND first_claim_at IS NULL AND NOT verification_history_unresolved
        AND NOT EXISTS (SELECT FROM public.post_interactions i WHERE i.post_id = p.post_id)
        AND (SELECT array_agg(q.text ORDER BY q.position) FROM public.published_verification_questions q
             WHERE q.post_id = p.post_id) = ARRAY[$4]::text[]
      FOR UPDATE`, [postId, ids[0], title, question]);
    if (!post) throw new FixtureError('This post is no longer ready for a first claim. Use a new LF_DEMO_RUN.');
    await client.query('COMMIT');
  } finally {
    // Closing also rolls back an unfinished transaction.
    await client.end();
  }
  console.log(JSON.stringify({ postId, title, finder: emails[0], claimant: emails[1], outsider: emails[2] }, null, 2));
}

try {
  await prepareDemo();
} catch (error) {
  console.error(error instanceof FixtureError ? error.message : `Could not prepare staging fixtures (${error.code ?? 'unexpected error'}).`);
  process.exitCode = 1;
}
