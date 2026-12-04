// Builds the ScoreCraft source ZIP.
//   node scripts/package-source.mjs [destination] [--allow-dirty]
// In a git checkout the file list comes from `git ls-files`, and uncommitted changes to tracked
// files stop the build unless --allow-dirty is given. The list is written into the archive as
// scorecraft/source-files.txt, so an unpacked archive can build the same archive again.
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { listSourceFiles, MANIFEST_HEADER, MANIFEST_NAME } from './source-files.mjs';

const args = process.argv.slice(2);
const allowDirty = args.includes('--allow-dirty');
const positional = args.filter((arg) => arg !== '--allow-dirty');
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const { files: paths } = await listSourceFiles(root, { requireClean: !allowDirty });
const files = Object.create(null);

for (const name of paths) {
  if (
    name.includes('\\') ||
    name.includes(':') ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error(`Invalid source archive path: ${name}`);
  }
  const file = path.join(root, name);
  if ((await realpath(file)) !== file) throw new Error(`Source archive cannot include symlinks: ${name}`);
  files[`scorecraft/${name}`] = new Uint8Array(await readFile(file));
}
files[`scorecraft/${MANIFEST_NAME}`] = new TextEncoder().encode([MANIFEST_HEADER, ...paths].join('\n') + '\n');

// ZIP stores local time; a fixed local date keeps archives reproducible.
const bytes = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
const destination = path.resolve(root, positional[0] ?? '.data/source.zip');
await mkdir(path.dirname(destination), { recursive: true });
await writeFile(destination, bytes);
console.log(`Source archive: ${destination} (${Object.keys(files).length} files, ${bytes.length} bytes)`);
