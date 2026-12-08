import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const requireCore = createRequire(new URL('../../../apps/core/package.json', import.meta.url));
const ts = requireCore('typescript');
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const core = path.join(repo, 'apps/core');
const mobile = path.join(repo, 'apps/mobile');

function moduleSpecifier(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return node.moduleReference.expression;
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
    return node.arguments[0];
  }
}

function pointsIntoCore(specifier, sourcePath) {
  if (!path.isAbsolute(specifier) && !specifier.startsWith('./') && !specifier.startsWith('../')) return false;
  const target = path.resolve(path.dirname(sourcePath), specifier);
  const relative = path.relative(core, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

test('Mobile imports shared workspace packages instead of paths into Core', () => {
  const files = ts.sys.readDirectory(mobile, ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'],
    ['**/node_modules/**', '**/.expo/**', 'android/**', 'ios/**', 'dist/**', 'build/**']);
  assert.ok(files.length, 'Expected Mobile source files');
  const violations = [];
  for (const file of files) {
    const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest, true);
    const visit = node => {
      const specifier = moduleSpecifier(node);
      if (specifier && ts.isStringLiteralLike(specifier) && pointsIntoCore(specifier.text, file)) {
        const { line } = source.getLineAndCharacterOfPosition(specifier.getStart(source));
        violations.push(`${path.relative(repo, file)}:${line + 1} → ${specifier.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.equal(violations.length, 0,
    ['Mobile must import shared rules through a workspace package.', ...violations].join('\n'));
});
