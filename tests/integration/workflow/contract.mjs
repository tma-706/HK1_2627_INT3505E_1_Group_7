import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import openapiTS from 'openapi-typescript';

const root = new URL('../../../docs/api/core/v1/openapi.yaml', import.meta.url);
const spec = parse(readFileSync(root, 'utf8'));
const files = new Map();
for (const [path, entry] of Object.entries(spec.paths)) {
  if (!entry.$ref) continue;
  const [file, pointer] = entry.$ref.split('#/');
  if (!files.has(file)) files.set(file, parse(readFileSync(new URL(file, root), 'utf8')));
  assert.equal(pointer.replaceAll('~1', '/').replaceAll('~0', '~'), path);
  assert.ok(files.get(file)[path], 'Missing path ' + path);
}
await openapiTS(root);
console.log('PASS OpenAPI path references and type generation');
