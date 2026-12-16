import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Catalog rows come from the disposable database in run.sh.
const rows = readFileSync(0, 'utf8').trim().split('\n').map(line => line.split('|'));
const diagram = readFileSync('docs/erd/full.mmd', 'utf8');
const columns = [], relations = [];
for (const [, table, body] of diagram.matchAll(/^    (\w+) \{\n([\s\S]*?)^    \}/gm)) {
  for (const line of body.trim().split('\n')) {
    const [type, name] = line.trim().split(/\s+/);
    columns.push([table, name, type]);
  }
}
for (const [, parent, child, keys] of diagram.matchAll(/^    (\w+) \S+ (\w+) : "([^"]+)"/gm)) {
  relations.push([child, parent, keys]);
}
const expectedColumns = [], expectedRelations = [];
for (const [kind, schema, table, name, detail] of rows) {
  assert.equal(schema, 'public');
  if (kind === 'column') expectedColumns.push([table, name, detail.replace(/^_(.+)$/, '$1[]')]);
  else expectedRelations.push([table, name, detail.match(/^FOREIGN KEY \(([^)]+)\)/)[1]]);
}
assert.deepEqual(columns.sort(), expectedColumns.sort());
assert.deepEqual(relations.sort(), expectedRelations.sort());
console.log('PASS ERD', columns.length, 'columns and', relations.length, 'foreign keys');
