import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const file = new URL('../../src/i18n/messages.ts', import.meta.url);
const fields = (message: string) => [...new Set(Array.from(message.matchAll(/\{(\w+)\}/g), (m) => m[1]))].sort();

// A missing field can silently drop a measure number, filename, or error reason
// from one language even when both strings render successfully.
test('translations preserve the values supplied by each English message', () => {
  const source = ts.createSourceFile('messages.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  let entries = 0;
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteralLike(node.initializer) &&
      ts.isStringLiteralLike(node.name)
    ) {
      assert.deepEqual(fields(node.initializer.text), fields(node.name.text), node.name.text);
      entries++;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(entries > 0, 'No messages were checked');
});
