// Checks that the source ZIP file list can be generated and names no private files.
//   node scripts/check-source-manifest.mjs           exit 1 if the list fails or has private paths
// In a git checkout the list is `git ls-files`, so new files must be added to git (`git add`)
// before they are packaged. In an unpacked source ZIP the list is the archive's source-files.txt.
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { listSourceFiles } from './source-files.mjs';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const { origin, files } = await listSourceFiles(root);
console.log(`Source archive list: ${files.length} files from ${origin}, no private paths.`);
