import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestHistory } from '../../../apps/mobile/src/features/claims/conversation-history.ts';
import { withRequestTimeout } from '../../../apps/mobile/src/features/claims/request-timeout.ts';

const conversation = { conversationId: 'chat-1', mode: 'readWrite' };
const message = (messageId, seconds) => ({
  messageId, conversationId: conversation.conversationId,
  sentAt: new Date(Date.UTC(2026, 11, 8, 3, 0, seconds)).toISOString(),
});

test('UC-19 refresh preserves a concurrent send and previously loaded older messages', () => {
  const older = message('message-older', 0);
  const original = message('message-a', 1);
  const fromPoll = message('message-b', 1);
  const sent = message('message-c', 2);
  const history = { conversation, messages: [sent, original, older], olderCursor: 'older-cursor' };
  const changed = { ...conversation, mode: 'readOnly' };
  const page = { items: [fromPoll, original], nextCursor: 'page-one-cursor' };

  assert.deepEqual(latestHistory(history, changed, page), {
    conversation: changed, messages: [sent, fromPoll, original, older], olderCursor: 'older-cursor',
  });
  assert.deepEqual(history.messages, [sent, original, older]);
  assert.deepEqual(page.items, [fromPoll, original]);
});

test('UC-19 initializes from a first page and discards history when the new page has no overlap', () => {
  const old = message('message-older', 0);
  const current = message('message-current', 1);
  const page = { items: [current], nextCursor: 'new-cursor' };
  const prior = { conversation, messages: [old], olderCursor: 'old-cursor' };
  const expected = { conversation, messages: [current], olderCursor: 'new-cursor' };
  assert.deepEqual(latestHistory(undefined, conversation, page), expected);
  assert.deepEqual(latestHistory(prior, conversation, page), expected);
  assert.deepEqual(latestHistory(prior, { ...conversation, mode: 'readOnly' }, { items: [], nextCursor: null }), {
    conversation: { ...conversation, mode: 'readOnly' }, messages: [], olderCursor: null,
  });
});

test('UC-16 and UC-19 reject a late response after leaving the active context', async () => {
  const controller = new AbortController();
  const network = Promise.withResolvers();
  const read = withRequestTimeout(controller, 1000, signal => {
    assert.equal(signal, controller.signal);
    return network.promise;
  });
  controller.abort();
  network.resolve({ status: 'approved' });
  await assert.rejects(read, /Yêu cầu đã dừng/u);
});

test('claim and chat requests abort at the timeout and clear timers after settlement', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = new AbortController();
  const network = Promise.withResolvers();
  const read = withRequestTimeout(pending, 1000, () => network.promise);
  t.mock.timers.tick(999);
  assert.equal(pending.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(pending.signal.aborted, true);
  network.resolve('late');
  await assert.rejects(read, /Yêu cầu đã dừng/u);

  const success = new AbortController();
  assert.equal(await withRequestTimeout(success, 1000, async () => 'ok'), 'ok');
  const failure = new AbortController();
  const outage = new TypeError('Network request failed');
  await assert.rejects(withRequestTimeout(failure, 1000, async () => { throw outage; }), error => error === outage);
  t.mock.timers.tick(1000);
  assert.equal(success.signal.aborted, false);
  assert.equal(failure.signal.aborted, false);
});
