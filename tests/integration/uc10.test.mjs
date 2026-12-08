import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { hashPassword } from '../../apps/core/dist/modules/identity/credentials.js';

const origin = new URL(process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443');
const project = process.env.COMPOSE_PROJECT_NAME;
assert.equal(origin.protocol, 'https:');
assert.equal(origin.hostname, '127.0.0.1');
assert.match(project ?? '', /^lf-contract-[a-z0-9_-]+$/);
const password = 'uc10-synthetic-pass-2026';
const dbArgs = ['exec', '-i', project + '-db-1', 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'campus_admin', '-d', 'campus'];
const sql = (input) => execFileSync('docker', dbArgs, { input, encoding: 'utf8' }).trim();

async function api(account, path, expected, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(new URL('/api/v1/' + path, origin), {
    method, headers: { ...(account && { Authorization: 'Bearer ' + account.token }),
      ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(12_000),
  });
  const data = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
  return data;
}

async function accounts() {
  const hash = await hashPassword(password);
  const users = Object.fromEntries(['author', 'selected', 'held', 'outsider', 'admin'].map(name => {
    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(token).digest('hex');
    return [name, { id, email: name + '-' + id + '@example.test', token, digest }];
  }));
  sql(`BEGIN;
    ${Object.entries(users).map(([name, a]) => `
      INSERT INTO public.identity_accounts (account_id, email_normalized, password_hash, verified_at, role)
      VALUES ('${a.id}', '${a.email}', '${hash}', now(), '${name === 'admin' ? 'admin' : 'member'}');
      INSERT INTO public.identity_sessions (token_digest, account_id, issued_at, expires_at)
      VALUES (decode('${a.digest}', 'hex'), '${a.id}', now(), now() + interval '8 hours');`).join('')}
    INSERT INTO public.return_review_readers VALUES ('${users.admin.id}');
    COMMIT;`);
  return users;
}

function fixture(type, users, title = 'UC10 Synthetic Item', withItems = true) {
  const postId = randomUUID();
  const ids = [randomUUID(), randomUUID()];
  const list = type === 'found' ? 'claims' : 'finder-responses';
  const kind = type === 'found' ? 'claim' : 'response';
  const questionId = randomUUID();
  const base = 'posts/' + postId;
  sql(`BEGIN;
    INSERT INTO public.posts (post_id, type, title, description, category_id, area_id,
      occurred_at, published_at, status, visibility, author_display_name, author_account_id, share_url, custody)
    VALUES ('${postId}', '${type}', '${title}', 'Dữ liệu tổng hợp', 'accessories', 'vnu-xuan-thuy',
      now(), now(), 'open', 'visible', 'UC10 Fixture', '${users.author.id}', '/posts/${postId}',
      ${type === 'found' ? "'heldByFinder'" : 'NULL'});
    ${type === 'found' ? `INSERT INTO public.published_verification_questions (post_id, question_id, position, text)
      VALUES ('${postId}', '${questionId}', 1, 'Vật có điểm gì đặc biệt?');` : ''}
    ${type === 'found' && withItems ? `UPDATE public.posts SET first_claim_at = now() WHERE post_id = '${postId}';` : ''}
    ${withItems ? ids.map((id, i) => `
      INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type, sender_account_id, status, author_readable)
      VALUES ('${kind}', '${id}', '${postId}', '${type}', '${(i === 0 ? users.selected : users.held).id}', 'pending', true);
      ${type === 'found' ? `INSERT INTO public.claim_submissions (claim_id, post_id, created_at) VALUES ('${id}', '${postId}', now() - ${i} * interval '1 second');
        INSERT INTO public.claim_verification_answers (post_id, claim_id, question_id, answer)
        VALUES ('${postId}', '${id}', '${questionId}', 'Thử nghiệm');`
    : `INSERT INTO public.finder_response_details (response_id, post_id, description, created_at, updated_at)
        VALUES ('${id}', '${postId}', 'Đã thấy vật', now() - ${i} * interval '1 second', now());`}`).join('') : ''}
    COMMIT;`);
  return { postId, ids, base, type, questionId, item: index => `${base}/${list}/${ids[index]}`,
    ownerPost: 'me/posts/' + postId, decision: { decision: type === 'found' ? 'approve' : 'accept' },
    countKey: type === 'found' ? 'newClaimCount' : 'newResponseCount' };
}

const chatPath = id => 'conversations/' + id;
const retPath = (f, id) => f.base + '/return-requests/' + id;
const inbox = async user => (await api(user, 'me/notifications?limit=50', 200)).items;
const confirm = (user, f, id, expectedEffect, expected = 200) =>
  api(user, f.base + '/return-confirmations', expected, { requestId: id, expectedEffect });
const cancel = (user, f, id, expected = 200) =>
  api(user, retPath(f, id) + '/my-cancellation', expected, { agreed: true }, 'PUT');
const workerTick = () => sql('SET ROLE identity_worker; SELECT public.deliver_return_reminders();');

async function select(users, f, index = 0) {
  const result = await api(users.author, f.item(index) + '/decisions', 200, f.decision);
  const chat = await api(users.author, chatPath(result.conversationId), 200);
  assert.equal(chat.mode, 'readWrite');
  assert.equal(Date.parse(chat.returnRequest.confirmationDueAt) - Date.parse(chat.returnRequest.startedAt), 604_800_000);
  return chat;
}

function rewind(id, seconds) {
  sql(`UPDATE public.post_returns SET started_at = clock_timestamp() - interval '${seconds} seconds'
    WHERE request_id = '${id}';`);
}

test('UC10 0.6 through HTTPS and PostgreSQL', async t => {
  const users = await accounts();
  const { author, selected, held, outsider, admin } = users;

  for (const type of ['found', 'lost']) {
    for (const initiator of [author, selected]) {
      await t.test(`${type}: ${initiator === author ? 'author' : 'partner'} confirms first; stale dialog and replay`, async () => {
        const title = 'UC10 Search ' + randomBytes(6).toString('hex');
        const f = fixture(type, users, title);
        const search = 'posts?q=' + encodeURIComponent(title);
        assert.equal((await api(author, f.ownerPost, 200))[f.countKey], 2);
        const chat = await select(users, f);
        const path = chatPath(chat.conversationId);
        const { requestId, confirmationDueAt } = chat.returnRequest;
        const other = initiator === author ? selected : author;
        assert.equal((await select(users, f)).conversationId, chat.conversationId);
        assert.equal((await api(author, f.ownerPost, 200))[f.countKey], 0);
        const heldItem = await api(held, f.item(1), 200);
        assert.equal(heldItem.status, 'held');
        assert.equal(heldItem.heldUntil, confirmationDueAt);
        assert.ok((await inbox(held)).some(n => n.event === 'itemHeld' && n.resourceId === f.ids[1] && n.target !== 'conversation'));
        assert.ok((await inbox(selected)).some(n => n.event === 'returnSelected' && n.resourceId === chat.conversationId));
        await api(held, path, 404);
        await api(outsider, retPath(f, requestId), 404);
        await confirm(outsider, f, requestId, 'invite', 404);
        await cancel(outsider, f, requestId, 404);
        if (type === 'found') {
          await api(null, f.base, 200);
          assert.ok((await api(null, search, 200)).items.some(item => item.postId === f.postId));
          await api(outsider, f.base + '/claim-questions', 409);
        } else await api(null, f.base, 404);
        await api(author, f.base + '/closures', 409, { reason: 'postedByMistake' });
        const first = await confirm(initiator, f, requestId, 'invite');
        assert.equal(first.status, 'pending');
        assert.equal(first.confirmationDueAt, confirmationDueAt);
        assert.equal((await confirm(initiator, f, requestId, 'invite')).myConfirmed, true);
        const invitation = (await inbox(other)).filter(n => n.event === 'returnInvitation' && n.resourceId === chat.conversationId);
        assert.equal(invitation.length, 1);
        assert.equal(invitation[0].target, 'conversation');
        assert.ok(!(await inbox(initiator)).some(n => n.event === 'returnInvitation' && n.resourceId === chat.conversationId));
        await confirm(other, f, requestId, 'invite', 409);
        const refreshed = await api(other, path, 200);
        assert.equal(refreshed.mode, 'readWrite');
        assert.equal(refreshed.returnRequest.otherConfirmed, true);
        assert.equal(refreshed.returnRequest.myConfirmed, false);
        await api(other, path + '/messages', 201, { text: 'Tin nhắn thử trước khi hoàn tất' });
        assert.equal((await confirm(other, f, requestId, 'complete')).status, 'confirmed');
        assert.equal((await confirm(other, f, requestId, 'complete')).status, 'confirmed');
        assert.equal((await api(author, path, 200)).mode, 'readOnly');
        assert.equal((await api(initiator, path + '/messages', 200)).items.length, 1);
        await api(initiator, path + '/messages', 409, { text: 'Cần từ chối tin này' });
        assert.equal((await api(held, f.item(1), 200)).endReason, 'returned');
        assert.equal((await api(author, f.ownerPost, 200)).status, 'returned');
        await api(null, f.base, 404);
        const feed = await api(null, 'posts?limit=50', 200);
        assert.ok(!feed.items.some(item => item.postId === f.postId));
        assert.deepEqual((await api(null, search, 200)).items, []);
        assert.equal((await inbox(initiator)).filter(n => n.event === 'returnCompleted' && n.resourceId === chat.conversationId).length, 1);
      });
    }

    for (const canceller of [author, selected]) {
      await t.test(`${type}: cancellation by ${canceller === author ? 'author' : 'partner'} restores held item`, async () => {
        const f = fixture(type, users);
        const chat = await select(users, f);
        const { requestId } = chat.returnRequest;
        const other = canceller === author ? selected : author;
        // Both variants of partial progress. The cancel action belongs to either participant.
        await confirm(type === 'found' ? canceller : other, f, requestId, 'invite');
        const ended = await cancel(canceller, f, requestId);
        assert.equal(ended.status, 'cancelled');
        assert.equal((await cancel(canceller, f, requestId)).finishedAt, ended.finishedAt);
        await cancel(other, f, requestId, 409);
        assert.equal((await api(other, chatPath(chat.conversationId), 200)).mode, 'readOnly');
        const expected = ended.cancelledBy === 'finder' ? 'returnCancelledByFinder' : 'returnCancelledByOwner';
        assert.equal((await inbox(other)).filter(n => n.event === expected && n.resourceId === chat.conversationId).length, 1);
        assert.equal((await api(held, f.item(1), 200)).status, 'pending');
        assert.equal((await api(author, f.ownerPost, 200))[f.countKey], 1);
        assert.ok((await inbox(held)).some(n => n.event === 'itemReviewResumed' && n.resourceId === f.ids[1]));
        const next = await select(users, f, 1);
        assert.notEqual(next.conversationId, chat.conversationId);
        assert.equal((await api(author, chatPath(chat.conversationId), 200)).mode, 'readOnly');
        await cancel(author, f, next.returnRequest.requestId);
      });
    }
  }

  await t.test('a migrated active return takes precedence over a prior cancellation on the same chat', async () => {
    const f = fixture('lost', users);
    const chat = await select(users, f);
    const { requestId } = chat.returnRequest;
    sql(`INSERT INTO public.post_returns
      (request_id, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id, started_at, finished_at, status)
      SELECT gen_random_uuid()::text, post_id, interaction_kind, interaction_id, initiator_id, counterpart_id,
        started_at + interval '1 hour', started_at + interval '2 hours', 'cancelled'
      FROM public.post_returns WHERE request_id = '${requestId}';
      UPDATE public.post_returns SET started_at = started_at - interval '3 hours' WHERE request_id = '${requestId}';`);
    const current = await api(selected, chatPath(chat.conversationId), 200);
    assert.equal(current.returnRequest.requestId, requestId);
    assert.equal(current.mode, 'readWrite');
  });

  await t.test('two first-effect confirmations raced from the same snapshot require a new decision', async () => {
    const f = fixture('found', users);
    const chat = await select(users, f);
    const { requestId } = chat.returnRequest;
    const path = chatPath(chat.conversationId);
    const snapshots = await Promise.all([author, selected].map(user => api(user, path, 200)));
    assert.ok(snapshots.every(view => view.returnRequest.canConfirm && !view.returnRequest.otherConfirmed));
    const votes = await Promise.all([author, selected].map(user => fetch(new URL('/api/v1/' + f.base + '/return-confirmations', origin), {
      method: 'POST', headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, expectedEffect: 'invite' }),
    })));
    assert.deepEqual(votes.map(response => response.status).sort(), [200, 409]);
    const second = votes[0].status === 409 ? author : selected;
    const current = await api(second, path, 200);
    assert.equal(current.returnRequest.status, 'pending');
    assert.equal(current.returnRequest.myConfirmed, false);
    assert.equal(current.returnRequest.otherConfirmed, true);
    await confirm(second, f, requestId, 'complete');
  });

  await t.test('either participant can cancel before confirmation', async () => {
    for (const [type, user] of [['found', author], ['lost', selected]]) {
      const f = fixture(type, users);
      const chat = await select(users, f);
      const ended = await cancel(user, f, chat.returnRequest.requestId);
      assert.equal(ended.status, 'cancelled');
      assert.equal(ended.myConfirmed, false);
      assert.equal(ended.otherConfirmed, false);
      assert.equal((await api(held, f.item(1), 200)).status, 'pending');
    }
  });

  await t.test('concurrent approval and concurrent terminal writes have one outcome', async () => {
    const f = fixture('found', users);
    const votes = await Promise.all(f.ids.map((_, i) => fetch(new URL('/api/v1/' + f.item(i) + '/decisions', origin), {
      method: 'POST', headers: { Authorization: 'Bearer ' + author.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(f.decision),
    })));
    assert.deepEqual(votes.map(v => v.status).sort(), [200, 409]);
    const winner = votes.findIndex(v => v.status === 200);
    const peer = winner === 0 ? selected : held;
    const chosen = await votes[winner].json();
    const chat = await api(author, chatPath(chosen.conversationId), 200);
    const { requestId } = chat.returnRequest;
    await confirm(peer, f, requestId, 'invite');
    const results = await Promise.all([
      fetch(new URL('/api/v1/' + f.base + '/return-confirmations', origin), {
        method: 'POST', headers: { Authorization: 'Bearer ' + author.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, expectedEffect: 'complete' }),
      }),
      fetch(new URL('/api/v1/' + retPath(f, requestId) + '/my-cancellation', origin), {
        method: 'PUT', headers: { Authorization: 'Bearer ' + peer.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ agreed: true }),
      }),
    ]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal((await api(author, chatPath(chosen.conversationId), 200)).mode, 'readOnly');
  });

  await t.test('Worker has two reminder thresholds, catches up once, and expires even without confirmations', async () => {
    const f = fixture('lost', users);
    const chat = await select(users, f);
    const { requestId } = chat.returnRequest;
    const events = 'SELECT event, count(*) FROM public.return_activity WHERE dedupe_key = ' + "'"+requestId+"' GROUP BY event ORDER BY event;";
    rewind(requestId, 143 * 3600 + 59 * 60);
    workerTick();
    assert.ok(!sql(events).includes('returnReminder'));
    rewind(requestId, 144 * 3600 + 1);
    workerTick();
    workerTick();
    assert.match(sql(events), /returnReminder24\|2/);
    await confirm(author, f, requestId, 'invite');
    rewind(requestId, 156 * 3600 + 1);
    workerTick();
    workerTick();
    assert.match(sql(events), /returnReminder12\|1/);
    const eligiblePush = event => sql(`SET ROLE identity_worker;
      SELECT count(*) FROM public.return_push_target('${event.notificationId}', '${selected.id}');`);
    const oldReminder = (await inbox(selected)).find(n => n.event === 'returnReminder24' && n.resourceId === chat.conversationId);
    assert.equal(eligiblePush(oldReminder), '0');
    const recipient = (await inbox(selected)).filter(n => n.event === 'returnReminder12' && n.resourceId === chat.conversationId);
    assert.equal(recipient.length, 1);
    assert.equal(recipient[0].target, 'conversation');
    assert.equal(eligiblePush(recipient[0]), '1');
    await cancel(selected, f, requestId);
    assert.equal(eligiblePush(recipient[0]), '0');
    assert.ok(!(await inbox(author)).some(n => n.event === 'returnReminder12' && n.resourceId === chat.conversationId));

    const catchup = fixture('lost', users);
    const late = await select(users, catchup);
    rewind(late.returnRequest.requestId, 157 * 3600);
    workerTick();
    workerTick();
    const activity = (await inbox(author)).filter(n => n.resourceId === late.conversationId);
    assert.deepEqual(activity.filter(n => n.event.startsWith('returnReminder')).map(n => n.event), ['returnReminder12']);

    const expired = fixture('lost', users);
    const idle = await select(users, expired);
    rewind(idle.returnRequest.requestId, 168 * 3600 + 1);
    workerTick();
    const final = await api(author, chatPath(idle.conversationId), 200);
    assert.equal(final.returnRequest.status, 'expired');
    assert.equal(final.returnRequest.finishedAt, final.returnRequest.confirmationDueAt);
    assert.equal(final.mode, 'readOnly');
    assert.equal((await api(author, expired.ownerPost, 200)).status, 'open');
    assert.equal((await api(held, expired.item(1), 200)).endReason, 'expired');
    for (const user of [author, selected]) {
      assert.ok((await inbox(user)).some(n => n.event === 'returnExpired' && n.resourceId === idle.conversationId));
    }
    await cancel(author, expired, idle.returnRequest.requestId, 409);
    await confirm(selected, expired, idle.returnRequest.requestId, 'invite', 409);
    assert.ok(!(await api(admin, 'admin/return-reviews', 200)).items.some(row => row.requestId === idle.returnRequest.requestId));
    await api(author, expired.base + '/reports', 201, { reason: 'other', returnRequestId: idle.returnRequest.requestId });
    await api(author, expired.base + '/reports', 409, { reason: 'other', returnRequestId: idle.returnRequest.requestId });
    assert.ok((await api(admin, 'admin/return-reviews', 200)).items.some(row => row.requestId === idle.returnRequest.requestId));
    await api(outsider, 'admin/return-reviews', 403);
  });

  await t.test('measure inbox visibility after an invitation and a scheduled Worker reminder', async evidence => {
    const f = fixture('lost', users);
    const chat = await select(users, f);
    const { requestId } = chat.returnRequest;
    await confirm(author, f, requestId, 'invite');
    const invitation = (await inbox(selected)).find(n =>
      n.event === 'returnInvitation' && n.resourceId === chat.conversationId);
    assert.ok(invitation);
    evidence.diagnostic(`First confirmation event to HTTPS inbox read: ${Date.now() - Date.parse(invitation.createdAt)} ms`);

    rewind(requestId, 144 * 3600 - 1);
    const threshold = Number(sql(`SELECT extract(epoch FROM deadline_at - interval '24 hours') * 1000
      FROM public.post_returns WHERE request_id = '${requestId}';`));
    let reminder;
    for (let i = 0; i < 24 && !reminder; i++) {
      reminder = (await inbox(selected)).find(n =>
        n.event === 'returnReminder24' && n.resourceId === chat.conversationId);
      if (!reminder) await delay(200);
    }
    assert.ok(reminder, 'The running Worker should publish the due 24-hour reminder');
    evidence.diagnostic(`24-hour threshold to HTTPS inbox read: ${Date.now() - threshold} ms`);
  });

  await t.test('confirmation queued before cutoff loses if it takes the post lock after cutoff', async () => {
    const f = fixture('found', users);
    const chat = await select(users, f);
    const returnId = chat.returnRequest.requestId;
    const lock = spawn('docker', dbArgs, { stdio: ['pipe', 'pipe', 'inherit'] });
    const exit = new Promise(resolve => lock.once('close', resolve));
    lock.stdin.end(`BEGIN;
      SELECT 1 FROM public.posts WHERE post_id = '${f.postId}' FOR UPDATE;
      UPDATE public.post_returns SET started_at = clock_timestamp() - interval '604799 seconds' WHERE request_id = '${returnId}';
      SELECT 'locked';
      SELECT pg_sleep(1.5);
      COMMIT;`);
    await new Promise(resolve => lock.stdout.on('data', buf => { if (String(buf).includes('locked')) resolve(); }));
    await confirm(author, f, returnId, 'invite', 409);
    assert.equal(await exit, 0);
    const expired = await api(selected, chatPath(chat.conversationId), 200);
    assert.equal(expired.returnRequest.finishedAt, expired.returnRequest.confirmationDueAt);
    assert.equal(expired.returnRequest.myConfirmed, false);
    assert.equal(expired.returnRequest.otherConfirmed, false);
    const newClaim = await api(outsider, f.base + '/claims', 201,
      { answers: [{ questionId: f.questionId, answer: 'Thử gửi sau thời hạn' }] });
    assert.equal(newClaim.status, 'pending');
  });

  await t.test('ordinary closure ends pending items and reopening keeps historical outcomes', async () => {
    const f = fixture('lost', users);
    await api(outsider, f.base + '/closures', 404, { reason: 'resolvedElsewhere' });
    await api(author, f.base + '/closures', 200, { reason: 'resolvedElsewhere' });
    assert.equal((await api(held, f.item(1), 200)).endReason, 'closed');
    await api(author, f.base + '/reopenings', 200, undefined, 'POST');
    assert.equal((await api(held, f.item(1), 200)).status, 'superseded');
    const oldClosure = fixture('lost', users, 'Closed synthetic', false);
    await api(author, oldClosure.base + '/closures', 200, { reason: 'postedByMistake' });
    sql(`UPDATE public.posts SET lifecycle_changed_at = now() - interval '168 hours' WHERE post_id = '${oldClosure.postId}';`);
    await api(author, oldClosure.base + '/reopenings', 409, undefined, 'POST');
  });

  if (process.env.LF_UC10_ANDROID_FIXTURES) {
    const found = fixture('found', users, 'UC10 Android Found');
    const lost = fixture('lost', users, 'UC10 Android Lost');
    writeFileSync(process.env.LF_UC10_ANDROID_FIXTURES,
      JSON.stringify({ password, author: author.email, selected: selected.email, held: held.email, found, lost }), { mode: 0o600 });
  }
});
