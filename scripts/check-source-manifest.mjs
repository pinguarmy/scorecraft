// Checks that the source ZIP file list can be generated and names no private files.
//   node scripts/check-source-manifest.mjs           exit 1 if the list fails or has private paths
// In a git checkout the list is `git ls-files`, so new files must be added to git (`git add`)
// before they are packaged. In an unpacked source ZIP the list is the archive's source-files.txt.
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { listSourceFiles } from './source-files.mjs';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const { origin, files } = await listSourceFiles(root);
// Local libraries, scan evidence and environment files must never reach the public archive.
const privatePath = /(^|\/)(\.data|evidence)(\/|$)|(^|\/)\.env/;
const found = files.filter((name) => privatePath.test(name));

if (!files.length) {
  console.error(`The source archive list from ${origin} is empty.`);
  process.exit(1);
}
if (found.length) {
  console.error('The source archive list includes private paths:');
  for (const name of found) console.error(`  ${name}`);
  console.error('Remove them from git (`git rm --cached`) and add them to .gitignore.');
  process.exit(1);
}
console.log(`Source archive list: ${files.length} files from ${origin}, no private paths.`);
