import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './report.mjs';
const summary = (...statuses) => summarize(statuses.map(status=>({status})));
test('missing evidence cannot count as a pass', () => {
  assert.deepEqual(summary('passed','not-run','na'), {status:'not-run',applicable:2,ran:1,passed:1,failed:0});
  assert.equal(summary('na').status,'na');
  assert.equal(summary('passed','na').status,'passed');
  assert.equal(summary('failed','not-run').status,'failed');
});
