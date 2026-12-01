import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const expected = new Map([
  ['mac', ['.dmg']],
  ['win', ['.zip', '-setup.exe']],
  ['linux', ['.tar.gz']],
]).get(process.argv[2]);
assert.ok(expected, 'Usage: node scripts/desktop/smoke-checksums.mjs mac|win|linux');
const release = fileURLToPath(new URL('../../desktop-release/', import.meta.url));
const files = (await readdir(release)).filter((name) => /^ScoreCraft-[\w.-]+$/.test(name));
for (const suffix of expected) {
  const matches = files.filter((name) => name.endsWith(suffix));
  assert.equal(matches.length, 1, `Expected exactly one tested ${suffix} download`);
  const [name] = matches;
  const file = path.join(release, name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  const line = `${hash.digest('hex')}  ${name}\n`;
  await writeFile(`${file}.sha256`, line);
  process.stdout.write(line);
}
