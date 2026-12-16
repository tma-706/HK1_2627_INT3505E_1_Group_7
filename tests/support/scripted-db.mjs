import assert from 'node:assert/strict';

export function scriptedDb(...steps) {
  let next = 0;
  let mismatch;
  async function query(sql, args = []) {
    const step = steps[next++];
    try {
      assert.ok(step, `Unexpected query: ${sql.trim()}`);
      assert.match(sql.replace(/\s+/g, ' ').trim(), step.sql);
      step.check?.(args);
    } catch (error) {
      mismatch ??= error;
      throw error;
    }
    if (step.error) throw step.error;
    return { rows: step.rows ?? [], rowCount: step.rowCount ?? step.rows?.length ?? 0 };
  }

  return {
    query,
    async connect() { return { query, release() {} }; },
    assertDone() {
      if (mismatch) throw mismatch;
      assert.equal(next, steps.length, 'Expected all scripted queries to run');
    },
  };
}
