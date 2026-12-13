// Builds the ScoreCraft source ZIP from the files tracked by Git.
//   node scripts/package-source.mjs [destination] [--allow-dirty]
// Uncommitted changes to tracked files stop the build unless --allow-dirty is given,
// so an archive always matches a commit.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const args = process.argv.slice(2);
const allowDirty = args.includes('--allow-dirty');
const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...options) => execFileSync('git', options, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

if (!allowDirty && git('status', '--porcelain', '--untracked-files=no').trim()) {
  throw new Error('Tracked files have uncommitted changes. Commit or stash them, or pass --allow-dirty.');
}
const files = {};
for (const name of git('ls-files', '-z').split('\0').filter(Boolean).sort()) {
  if (existsSync(path.join(root, name))) files[`scorecraft/${name}`] = readFileSync(path.join(root, name));
}
// ZIP stores local time; a fixed date keeps archives reproducible.
const bytes = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
const destination = path.resolve(root, args.find((arg) => arg !== '--allow-dirty') ?? '.data/source.zip');
mkdirSync(path.dirname(destination), { recursive: true });
writeFileSync(destination, bytes);
console.log(`Source archive: ${destination} (${Object.keys(files).length} files, ${bytes.length} bytes)`);
