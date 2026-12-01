import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptToken, encryptToken } from '../apps/core/dist/modules/identity/credentials.js';
import {
  createIdentityService, isRegistrationPassword, isVerificationToken, normalizeEmail,
} from '../apps/core/dist/modules/identity/service.js';

const now = new Date('2026-12-02T00:00:00Z');
const token = 'a'.repeat(43);
const email = 'member@example.test';
const key = Buffer.alloc(32, 7);
const account = {
  account_id: 'member-id', role: 'member', email_normalized: email,
  verified_at: new Date('2026-12-01T00:00:00Z'), moderation_until: null,
};

function identityFixture(transactionReads, directReads = []) {
  const statements = [];
  const updates = [];
  const client = {
    async query(sql, values) {
      statements.push(sql);
      if (/^\s*SELECT/.test(sql) || sql.includes('RETURNING failures, locked_until')) {
        assert.ok(transactionReads.length, 'Unexpected transaction read');
        return { rows: transactionReads.shift() };
      }
      if (/^\s*UPDATE/.test(sql)) updates.push(values);
      return { rows: [] };
    },
    release() { statements.push('RELEASE'); },
  };
  const db = {
    async connect() { return client; },
    async query() {
      assert.ok(directReads.length, 'Unexpected read outside the transaction');
      return { rows: directReads.shift() };
    },
  };
  return { service: createIdentityService(db, key, () => now), updates, statements };
}

test('UC01 normalizes equivalent emails and rejects invalid local parts and domains', () => {
  assert.equal(normalizeEmail('  Member+TAG@Example.Test  '), 'member+tag@example.test');
  assert.equal(normalizeEmail('a'.repeat(64) + '@example.test')?.length, 77);
  for (const value of ['a'.repeat(65) + '@example.test', 'a..b@example.test',
    'a@-example.test', 'a@example..test', 'a@b@c', undefined]) {
    assert.equal(normalizeEmail(value), null);
  }
});

test('UC01/03/04 password length counts Unicode code points and token shape is exact', () => {
  for (const length of [14, 15, 128, 129]) {
    assert.equal(isRegistrationPassword('🧪'.repeat(length)), length >= 15 && length <= 128);
  }
  assert.equal(isVerificationToken(token), true);
  for (const value of [token.slice(1), token + '=', token + ' ', null]) {
    assert.equal(isVerificationToken(value), false);
  }
});

test('UC01/03 outbox token envelope round-trips only with the original event', () => {
  const envelope = encryptToken(token, key, 'event-1');
  assert.equal(decryptToken(envelope, key, 'event-1'), token);
  assert.throws(() => decryptToken(envelope, key, 'event-2'));
});

test('UC01 verification consumes a valid token and updates the account', async () => {
  const fixture = identityFixture([[account], [{ ...account, verified_at: null }], [
    { expires_at: new Date(+now + 1), consumed_at: null },
  ]]);
  assert.equal(await fixture.service.verify(token), 'verified');
  assert.equal(fixture.updates.length, 2);
  assert.deepEqual(fixture.updates.map(values => values[1]), [now, now]);
  assert.deepEqual(fixture.statements.slice(-2), ['COMMIT', 'RELEASE']);
});

for (const [label, tokenState] of [
  ['expires at the current instant', { expires_at: now, consumed_at: null }],
  ['has already been consumed', { expires_at: new Date(+now + 1), consumed_at: now }],
]) {
  test('UC01 verification makes no updates when the token ' + label, async () => {
    const fixture = identityFixture([[account], [{ ...account, verified_at: null }], [tokenState]]);
    assert.equal(await fixture.service.verify(token), 'gone');
    assert.deepEqual(fixture.updates, []);
  });
}

test('UC02 session authorization short-circuits for malformed credentials', async () => {
  const fixture = identityFixture([]);
  const action = () => assert.fail('Session callback must not run');
  assert.deepEqual(await fixture.service.withSession('invalid', false, action), { status: 'invalidSession' });
  assert.deepEqual(fixture.statements, []);
});

for (const [label, session] of [
  ['expires now', { expires_at: now, revoked_at: null }],
  ['was revoked', { expires_at: new Date(+now + 1), revoked_at: now }],
]) {
  test('UC02 session authorization rejects an existing token that ' + label, async () => {
    const { service } = identityFixture([[account], [account], [session]]);
    assert.deepEqual(await service.withSession(token, false, () => assert.fail('Unexpected callback')), {
      status: 'invalidSession',
    });
  });
}

test('UC02 valid session respects the end of moderation and exposes the resolved account', async () => {
  const session = { expires_at: new Date(+now + 1), revoked_at: null };
  const locked = identityFixture([[account], [{ ...account, moderation_until: new Date(+now + 1) }], [session]]);
  assert.deepEqual(await locked.service.withSession(token, false, () => assert.fail('Unexpected callback')), {
    status: 'forbidden',
  });
  const unlocked = identityFixture([[account], [{ ...account, moderation_until: now }], [session]]);
  const result = await unlocked.service.withSession(token, false, (_, resolved) => resolved.account_id);
  assert.deepEqual(result, { status: 'allowed', value: account.account_id });
});

test('UC02 active login lock returns rounded-up Retry-After without writing', async () => {
  const fixture = identityFixture([], [[{ password_hash: null, locked_until: new Date(+now + 1001) }]]);
  assert.deepEqual(await fixture.service.createPasswordSession(email, 'synthetic password'), {
    status: 'locked', retryAfter: 2,
  });
  assert.deepEqual(fixture.statements, []);
});

for (const [label, tokenState] of [
  ['has expired', { expires_at: now }],
  ['was consumed', { consumed_at: now }],
  ['was revoked', { revoked_at: now }],
]) {
  test('UC03 password reset rejects a token that ' + label + ' before writing', async () => {
    const target = { ...account, expires_at: new Date(+now + 1), consumed_at: null, revoked_at: null, ...tokenState };
    const fixture = identityFixture([], [[target]]);
    assert.equal(await fixture.service.resetPassword(token, 'synthetic password'), 'gone');
    assert.deepEqual(fixture.statements, []);
  });
}
