import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

for (const app of ['core', 'mobile']) {
  test(`${app} keeps shared code independent and application wiring at the top`, () => {
    const root = resolve(import.meta.dirname, '../../apps', app, 'src');
    const violations = [];
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue;
      const source = readFileSync(join(root, file), 'utf8');
      for (const { fileName } of ts.preProcessFile(source).importedFiles) {
        if (!fileName.startsWith('.')) continue;
        const target = resolve(root, dirname(file), fileName);
        const dependency = relative(root, target);
        const layer = file.split('/')[0];
        const targetLayer = dependency.split('/')[0];
        if (layer === 'shared' && targetLayer !== 'shared'
          || ['modules', 'features'].includes(layer) && ![layer, 'shared'].includes(targetLayer)
          || app === 'mobile' && file.endsWith('.ts') && existsSync(target + '.tsx')) {
          violations.push(file + ' -> ' + dependency);
        }
      }
    }
    assert.deepEqual(violations, []);
  });
}
