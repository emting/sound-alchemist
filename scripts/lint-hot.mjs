#!/usr/bin/env node
// Strict zero-allocation AST linter for *.hot.ts per-frame hot loops.
// Forbids heap allocations (new, {}, [], closures, spread, template interpolation,
// allocating array/object/string methods, regex literals, string concatenation)
// in any *.hot.ts file so 60 FPS combat stays GC-free under high enemy counts.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const FORBIDDEN_METHODS = new Set([
  'map',
  'filter',
  'reduce',
  'reduceRight',
  'slice',
  'splice',
  'concat',
  'flat',
  'flatMap',
  'forEach',
  'push',
  'unshift',
  'sort',
  'split',
  'join',
  'toString',
  'toFixed',
  'match',
  'replace',
  'replaceAll',
  'substring',
  'substr',
  'trim',
]);

const FORBIDDEN_STATIC_CALLS = new Set([
  'Object.keys',
  'Object.values',
  'Object.entries',
  'Object.assign',
  'Object.fromEntries',
  'Object.create',
  'Array.from',
  'Array.of',
  'JSON.stringify',
  'JSON.parse',
]);

export function lintHotSource(sourceText, filePath = 'inline.hot.ts') {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
  const violations = [];

  const report = (node, rule, message) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    violations.push({
      file: filePath,
      line: line + 1,
      column: character + 1,
      rule,
      message,
    });
  };

  function visit(node) {
    // Skip type-only nodes (erased at compile time, never allocate at runtime).
    if (
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isImportDeclaration(node)
    ) {
      return;
    }

    if (ts.isNewExpression(node)) {
      report(node, 'hot/no-new', 'Heap allocation via `new` is forbidden in *.hot.ts.');
    } else if (ts.isObjectLiteralExpression(node)) {
      report(node, 'hot/no-object-literal', 'Object literal `{}` allocation is forbidden in *.hot.ts.');
    } else if (ts.isArrayLiteralExpression(node)) {
      report(node, 'hot/no-array-literal', 'Array literal `[]` allocation is forbidden in *.hot.ts.');
    } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      report(node, 'hot/no-closure', 'Closure allocation (arrow/function expression) is forbidden in *.hot.ts.');
    } else if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node)) {
      report(node, 'hot/no-spread', 'Spread syntax `...` allocates a new container and is forbidden in *.hot.ts.');
    } else if (ts.isTemplateExpression(node)) {
      report(node, 'hot/no-template-alloc', 'Interpolated template literal allocates a string and is forbidden in *.hot.ts.');
    } else if (ts.isRegularExpressionLiteral(node)) {
      report(node, 'hot/no-regex-literal', 'RegExp literal is forbidden in *.hot.ts.');
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      if (
        ts.isStringLiteral(node.left) ||
        ts.isNoSubstitutionTemplateLiteral(node.left) ||
        ts.isStringLiteral(node.right) ||
        ts.isNoSubstitutionTemplateLiteral(node.right)
      ) {
        report(node, 'hot/no-string-concat', 'String concatenation via `+` is forbidden in *.hot.ts.');
      }
    } else if (ts.isCallExpression(node)) {
      const expr = node.expression;
      if (ts.isPropertyAccessExpression(expr)) {
        const methodName = expr.name.text;
        const receiverText = expr.expression.getText(sf);
        const qualified = `${receiverText}.${methodName}`;
        if (FORBIDDEN_STATIC_CALLS.has(qualified)) {
          report(node, 'hot/no-alloc-call', `Allocating static call \`${qualified}()\` is forbidden in *.hot.ts.`);
        } else if (FORBIDDEN_METHODS.has(methodName)) {
          report(node, 'hot/no-alloc-method', `Allocating method \`.${methodName}()\` is forbidden in *.hot.ts.`);
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return violations;
}

function collectHotFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectHotFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.hot.ts')) {
      out.push(full);
    }
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const hotDir = path.join(root, 'src', 'hot');
  const files = collectHotFiles(hotDir).sort();
  if (files.length === 0) {
    console.error('No *.hot.ts files found under src/hot.');
    process.exit(1);
  }

  let totalViolations = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file);
    const violations = lintHotSource(src, rel);
    for (const v of violations) {
      console.error(`${v.file}:${v.line}:${v.column}  error  [${v.rule}] ${v.message}`);
    }
    totalViolations += violations.length;
  }

  if (totalViolations > 0) {
    console.error(`\nhot-lint failed: ${totalViolations} allocation violation(s) across ${files.length} *.hot.ts file(s).`);
    process.exit(1);
  }
  console.log(`hot-lint passed: 0 allocation violations across ${files.length} *.hot.ts file(s) (${files.map(f => path.relative(root, f)).join(', ')}).`);
}
