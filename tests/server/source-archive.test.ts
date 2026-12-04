import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('source packaging rejects private paths in Git and in an extracted archive', (t) => {
  // Inside the project so the fixture uses the same installed ZIP dependency on every platform.
  const scratch = fileURLToPath(new URL('../../.data/', import.meta.url));
  mkdirSync(scratch, { recursive: true });
  const cwd = mkdtempSync(path.join(scratch, 'source-archive-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(path.join(cwd, 'scripts'));
  for (const name of ['package-source.mjs', 'source-files.mjs']) {
    copyFileSync(new URL(`../../scripts/${name}`, import.meta.url), path.join(cwd, 'scripts', name));
  }
  writeFileSync(path.join(cwd, '.env.fixture'), 'not private: test fixture\n');
  writeFileSync(path.join(cwd, 'source-files.txt'), '.env.fixture\n');

  function assertRejected(reason: RegExp, ...flags: string[]) {
    const result = spawnSync(process.execPath, ['scripts/package-source.mjs', 'source.zip', ...flags], {
      cwd,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, reason);
    assert.equal(existsSync(path.join(cwd, 'source.zip')), false);
  }
  const privatePath = /private paths:[\s\S]*\.env\.fixture/;
  assertRejected(privatePath); // A source ZIP extracted inside a different repository is still an archive.
  writeFileSync(path.join(cwd, 'source-files.txt'), 'scripts/package-source.mjs\nscripts/package-source.mjs\n');
  assertRejected(/Duplicate paths in source-files\.txt/);

  for (const args of [
    ['init', '--template='],
    ['add', '--force', '.env.fixture'],
  ]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  assertRejected(privatePath, '--allow-dirty'); // The local dirty-tree override must never allow private paths.
});
