import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
export const read = file => readFileSync(file, 'utf8');
export const yaml = name => parse(read('tests/security/scope/' + name + '.yaml'));
const root = 'docs/api/core/v1/';
const spec = parse(read(root + 'openapi.yaml'));
const files = new Map();
export const responses = new Map();
export const operations = [];
for (const [path, entry] of Object.entries(spec.paths)) {
  const file = entry.$ref?.split('#')[0];
  if (file && !files.has(file)) files.set(file, parse(read(root + file)));
  const item = file ? files.get(file)[path] : entry;
  for (const [method, op] of Object.entries(item)) {
    if (!/^(get|post|patch|put|delete|options|head|trace)$/.test(method)) continue;
    const security = op.security ?? spec.security;
    const auth = !security.length ? 'public' : security.some(s => !Object.keys(s).length) ? 'optional' : 'session';
    responses.set(op.operationId, {file:root + (file ?? 'openapi.yaml'), definitions:op.responses});
    operations.push({id:op.operationId, route:method.toUpperCase() + ' ' + spec.servers[0].url + path, auth});
  }
}
