import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const paginatedReads = new Set([
  'listPublicPosts', 'listMyPosts', 'listMyPostInteractionHistory', 'listPostClaims', 'listMyClaims',
  'listConversations', 'listMessages', 'listMyNotifications', 'listPendingReturnReviews', 'listAdminAccounts',
]);

export function fixtureSql(project, sql) {
  execFileSync('docker', ['exec', '-i', project + '-db-1', 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1',
    '-U', 'campus_admin', '-d', 'campus'], { input: sql, stdio: ['pipe', 'ignore', 'inherit'] });
}

export async function runResponseMatrix(check, { operations, fixtures, covered, project, activeOwner, ownerEmail, password, previousOwnerToken }) {
  async function probe(status, optionsFor) {
    for (const [id, original] of fixtures) {
      const fixture = original.token === previousOwnerToken ? { ...original, token: activeOwner.accessToken } : original;
      const entry = operations.get(id);
      if (!Object.hasOwn(entry.operation.responses, status) || covered.get(id)?.has(String(status))) continue;
      const options = optionsFor(id, fixture, entry);
      if (options) await check(id, status, options);
    }
  }

  await probe(400, (id, fixture, { method, placeholders }) => {
    if (method !== 'GET') return { ...fixture, malformedJson: true };
    if (paginatedReads.has(id)) return { ...fixture, query: { ...fixture.query, limit: '0' } };
    return { ...fixture, params: { ...fixture.params, [placeholders.at(-1)]: '\x01' } };
  });

  await probe(401, (id, fixture) => id === 'createPasswordSession' ? undefined : { ...fixture, token: undefined });
  await probe(404, (id, fixture, { placeholders }) => {
    if (id === 'updateMyProfile') return { ...fixture, body: { avatarUploadId: randomUUID() } };
    if (!placeholders.length) return;
    const params = Object.fromEntries(placeholders.map(name => [name, randomUUID()]));
    return { ...fixture, params };
  });

  assert.match(activeOwner.accountId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  fixtureSql(project, `UPDATE public.identity_accounts SET moderation_until = now() + interval '1 hour'
    WHERE account_id = '${activeOwner.accountId}'`);
  try {
    await probe(403, (id, fixture) => id === 'createPasswordSession'
      ? { body: { email: ownerEmail, password } }
      : { ...fixture, token: activeOwner.accessToken });
  } finally {
    fixtureSql(project, `UPDATE public.identity_accounts SET moderation_until = NULL
      WHERE account_id = '${activeOwner.accountId}'`);
  }

  // Separate synthetic addresses keep the quota cases independent of signup and reset.
  const email = 'contract-limits-' + randomUUID() + '@example.test';
  const failedLogin = { body: { email, password } };
  const failedChange = { token: activeOwner.accessToken,
    body: { currentPassword: 'incorrect-contract-password', newPassword: password } };
  for (let attempt = 0; attempt < 4; attempt++) {
    await check('createPasswordSession', 401, failedLogin);
    await check('changeMyPassword', 422, failedChange);
  }
  await check('createPasswordSession', 429, failedLogin);
  await check('changeMyPassword', 429, failedChange);
  for (const [id, accepted] of [['requestVerificationEmail', 3], ['requestPasswordReset', 4]]) {
    const options = { body: { email } };
    for (let attempt = 0; attempt < accepted; attempt++) await check(id, 202, options);
    await check(id, 429, options);
  }

  const database = project + '-db-1';
  const worker = project + '-worker-1';
  execFileSync('docker', ['stop', worker], { stdio: 'ignore' });
  try {
    execFileSync('docker', ['stop', database], { stdio: 'ignore' });
    try {
      await probe(503, (_id, fixture) => fixture);
    } finally {
      execFileSync('docker', ['start', database], { stdio: 'ignore' });
      const deadline = Date.now() + 30_000;
      while (execFileSync('docker', ['inspect', '--format', '{{.State.Health.Status}}', database], { encoding: 'utf8' }).trim() !== 'healthy') {
        assert.ok(Date.now() < deadline, 'PostgreSQL did not recover after the 503 cases');
        await delay(500);
      }
    }
  } finally {
    execFileSync('docker', ['start', worker], { stdio: 'ignore' });
  }
}
