import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('migration 023 uses review events, preserves terminal history and never replays it', () => {
  const project = process.env.COMPOSE_PROJECT_NAME;
  assert.match(project ?? '', /^lf-contract-[a-z0-9_-]+$/);
  const db = 'uc10_upgrade_' + randomBytes(6).toString('hex');
  function sql(input, database = db) {
    return execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1',
      '-U', 'campus_admin', '-d', database], { input, encoding: 'utf8' }).trim();
  }
  const full = readFileSync(new URL('../../db/init-local.sql', import.meta.url), 'utf8')
    // The disposable database is on the existing test cluster and reuses its login roles.
    .replace(/^ALTER ROLE .* PASSWORD .*;\n/gm, '')
    .replace(/^\s+\\ir ((?:migrations|fixtures)\/[^\n]+)\n/gm, (_, file) =>
      '\n' + readFileSync(new URL('../../db/' + file, import.meta.url), 'utf8') + '\n');
  const before = readFileSync(new URL('../../db/init-local.sql', import.meta.url), 'utf8');
  const last = before.lastIndexOf('\nBEGIN;');
  const upgrade = before.slice(last).replace(/^\s+\\ir ((?:migrations|fixtures)\/[^\n]+)\n/gm, (_, file) =>
    '\n' + readFileSync(new URL('../../db/' + file, import.meta.url), 'utf8') + '\n');
  assert.match(upgrade, /023_uc10_handover|ADD COLUMN initiator_confirmed_at/);
  const author = '10000000-0000-0000-0000-000000000001';
  const finder = '10000000-0000-0000-0000-000000000002';
  sql(`CREATE DATABASE ${db};`, 'postgres');
  try {
    sql(full.slice(0, full.lastIndexOf('\nBEGIN;')));
    sql(`
      INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash)
      VALUES ('${author}', 'author@example.test', 'unusable'), ('${finder}', 'finder@example.test', 'unusable');
      INSERT INTO public.posts (post_id, type, title, description, category_id, area_id, occurred_at, published_at,
        status, visibility, author_display_name, author_account_id, share_url)
      SELECT post, 'lost', 'Migration fixture', 'Migration fixture', 'accessories', 'vnu-xuan-thuy', now(), now(),
        CASE post WHEN 'pending' THEN 'pendingReturnConfirmation' WHEN 'confirmed' THEN 'returned' ELSE 'open' END,
        'visible', 'Fixture', '${author}', '/posts/' || post
      FROM unnest(ARRAY['pending','selected','missing','confirmed','cancelled','overdue']) post;
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
      SELECT 'response', 'item-' || post_id, post_id, 'lost', '${finder}', 'accepted', true FROM public.posts WHERE author_account_id = '${author}';
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
      VALUES ('response', 'old-superseded', 'selected', 'lost', '${finder}', 'superseded', true),
             ('response', 'old-pending', 'selected', 'lost', '${finder}', 'pending', true);
      INSERT INTO public.claim_conversations (conversation_id, response_id, post_id, updated_at)
      SELECT 'chat-' || post_id, interaction_id, post_id, now() - interval '1 hour'
      FROM public.post_interactions WHERE status = 'accepted';
      INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
      SELECT 'event-' || post_id, 'response', 'item-' || post_id, post_id, 'responseReviewed',
        CASE post_id WHEN 'overdue' THEN now() - interval '192 hours' ELSE now() - interval '48 hours' END
      FROM public.posts WHERE author_account_id = '${author}' AND post_id <> 'missing';
      INSERT INTO public.post_returns (request_id, post_id, interaction_kind, interaction_id, initiator_id,
        counterpart_id, started_at, finished_at, status, initiator_consent)
      SELECT post_id, post_id, 'response', 'item-' || post_id, '${finder}', '${author}', now() - interval '24 hours',
        CASE WHEN post_id IN ('confirmed','cancelled') THEN now() - interval '20 hours' END,
        CASE WHEN post_id IN ('confirmed','cancelled') THEN post_id ELSE 'pending' END, true
      FROM public.posts WHERE post_id IN ('pending','confirmed','cancelled');
      INSERT INTO public.return_reminders(request_id, post_id, recipient_id, hours, created_at)
      VALUES ('cancelled', 'cancelled', '${author}', 24, now() - interval '21 hours');
    `);
    sql(upgrade);
    sql(upgrade);
    assert.equal(sql("SELECT count(*) FROM public.schema_migrations WHERE version = '023';"), '1');
    assert.equal(sql("SELECT count(*) FROM public.return_activity;"), '0');
    assert.equal(sql("SELECT count(*) FROM public.return_reminders;"), '1');
    assert.equal(sql(`SELECT count(*) FROM public.post_returns r JOIN public.post_interaction_events e
      USING (post_id) WHERE r.started_at = e.occurred_at AND r.post_id IN ('pending','selected','overdue');`), '3');
    assert.equal(sql(`SELECT count(*) FROM public.post_returns r JOIN public.claim_conversations c
      USING (post_id) WHERE r.started_at = c.updated_at;`), '0');
    assert.equal(sql(`SELECT status || '|' || (initiator_confirmed_at > started_at)::text || '|' ||
      (counterpart_confirmed_at IS NULL)::text FROM public.post_returns WHERE post_id = 'pending';`), 'pending|true|true');
    assert.equal(sql(`SELECT status FROM public.posts WHERE post_id = 'pending';`), 'open');
    assert.equal(sql(`SELECT count(*) FROM public.post_returns WHERE post_id = 'missing';`), '0');
    assert.equal(sql(`SELECT end_reason FROM public.post_interactions WHERE post_id = 'missing';`), 'legacyUnresolved');
    assert.equal(sql(`SELECT status || '|' || (held_by_return IS NULL)::text FROM public.post_interactions
      WHERE interaction_id = 'old-superseded';`), 'superseded|true');
    assert.equal(sql(`SELECT (held_by_return IS NOT NULL)::text FROM public.post_interactions
      WHERE interaction_id = 'old-pending';`), 'true');
    assert.equal(sql(`SELECT count(*) FROM public.post_returns WHERE post_id = 'confirmed'
      AND initiator_confirmed_at IS NOT NULL AND counterpart_confirmed_at IS NOT NULL;`), '1');
    sql('SET ROLE identity_worker; SELECT public.deliver_return_reminders(); SELECT public.deliver_return_reminders();');
    assert.equal(sql("SELECT status FROM public.post_returns WHERE post_id = 'overdue';"), 'expired');
    assert.equal(sql("SELECT count(*) FROM public.return_activity WHERE post_id IN ('confirmed','cancelled','missing');"), '0');
    assert.equal(sql("SELECT count(*) FROM public.return_activity WHERE post_id = 'overdue' AND event = 'returnExpired';"), '2');
  } finally {
    sql(`DROP DATABASE ${db};`, 'postgres');
  }
});
