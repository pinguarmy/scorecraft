// Run on a clean directory containing downloaded, already-tested platform artifacts and source archives.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readFile, readdir, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { verifyMacApp, verifyMacDmg } from './electron-builder.config.mjs';

const [directory, ...sourceArchives] = process.argv.slice(2);
if (!directory || !sourceArchives.length || sourceArchives.some((f) => !/^[\w.+-]+\.(?:tar\.gz|zip)$/.test(f))) {
  throw new Error('Usage: node scripts/desktop/release-checksums.mjs <release-dir> <corresponding-source-asset> [...]');
}
const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const names = await readdir(directory);
const expected = ['-mac-arm64.dmg', '-mac-x64.dmg', '-win-x64-setup.exe', '-win-x64.zip', '-linux-amd64.deb'].map(
  (suffix) => `ScoreCraft-${version}${suffix}`,
);
async function digest(filename) {
  const full = path.join(directory, filename);
  const info = await lstat(full);
  if (!info.isFile() || !info.size) throw new Error(`Missing or empty release file: ${filename}`);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(full)) hash.update(chunk);
  return hash.digest('hex');
}
const assets = [...expected, 'scorecraft-source.zip', ...sourceArchives].sort();
const allowed = new Set([...assets, ...expected.map((f) => `${f}.sha256`), 'SHA256SUMS']);
for (const name of names) if (!allowed.has(name)) throw new Error(`Unexpected file in release directory: ${name}`);
// A smoke test starts the executable directly. It cannot establish that Finder
// will admit the downloaded app. Check the exact images being offered instead.
if (process.platform !== 'darwin') throw new Error('Finalize a release containing DMGs on macOS.');
for (const name of expected.filter((file) => file.endsWith('.dmg'))) {
  await verifyMacDmg(path.resolve(directory, name));
  const mount = await mkdtemp(path.join(tmpdir(), 'scorecraft-release-'));
  let attached = false;
  try {
    execFileSync('/usr/bin/hdiutil', [
      'attach',
      '-readonly',
      '-nobrowse',
      '-mountpoint',
      mount,
      path.resolve(directory, name),
    ]);
    attached = true;
    await verifyMacApp(path.join(mount, 'ScoreCraft.app'), { release: true });
  } finally {
    if (attached) execFileSync('/usr/bin/hdiutil', ['detach', mount]);
    await rmdir(mount);
  }
}
const lines = [];
for (const name of assets) {
  const line = `${await digest(name)}  ${name}`;
  if (expected.includes(name) && (await readFile(path.join(directory, `${name}.sha256`), 'utf8')).trim() !== line) {
    throw new Error(`Candidate differs from the native smoke-tested download: ${name}`);
  }
  lines.push(line);
}
await writeFile(path.join(directory, 'SHA256SUMS'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
