import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './report.mjs';
import { fieldError } from './integration/responses.mjs';
import { cases } from './check-scope.mjs';

const summary = (...statuses) => summarize(statuses.map(status=>({status})));
test('missing evidence cannot count as a pass', () => {
  assert.deepEqual(summary('passed','not-run','na'), {status:'not-run',applicable:2,ran:1,passed:1,failed:0});
  assert.equal(summary('na').status,'na');
  assert.equal(summary('passed','na').status,'passed');
  assert.equal(summary('failed','not-run').status,'failed');
});

test('field checks reject nested extra fields without emitting payload values', () => {
  const item = {messageId:'m',conversationId:'c',senderId:'a',text:'example',sentAt:'2026-12-01T00:00:00Z'};
  const page = {items:[item],nextCursor:null};
  assert.equal(fieldError('listMessages',200,page),undefined);
  item.privateNote='sensitive fixture';
  assert.equal(fieldError('listMessages',200,page),'listMessages/200 /items/0 additionalProperties');
});

test('every applicable surface has a concrete test or named release requirement', () => {
  const gaps = [...cases.values()].filter(c=>!c.reason && c.runner==='planned');
  assert.deepEqual(gaps.map(c=>c.caseId),[]);
});
