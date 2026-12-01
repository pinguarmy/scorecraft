import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const directory = new URL('../../src/i18n/catalogs/', import.meta.url);
const fields = (message: string) => [...new Set(Array.from(message.matchAll(/\{(\w+)\}/g), (m) => m[1]))].sort();

// A missing field can silently drop a measure number, filename, or error reason
// from one language even when both strings render successfully.
test('translations preserve the values supplied by each English message', () => {
  let entries = 0;
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.ts'))) {
    const source = ts.createSourceFile(name, readFileSync(new URL(name, directory), 'utf8'), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'createTranslator'
      ) {
        const catalog = node.arguments[0];
        if (catalog && ts.isObjectLiteralExpression(catalog)) {
          for (const entry of catalog.properties) {
            if (!ts.isPropertyAssignment(entry) || !ts.isStringLiteralLike(entry.initializer)) continue;
            if (!ts.isStringLiteralLike(entry.name) && !ts.isIdentifier(entry.name)) continue;
            const key = entry.name.text;
            assert.deepEqual(fields(entry.initializer.text), fields(key), `${name}: ${key}`);
            entries++;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.ok(entries > 0, 'No localized message catalogs were checked');
});
