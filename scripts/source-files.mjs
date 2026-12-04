// Lists the files that belong in the ScoreCraft source ZIP.
// In a git checkout of ScoreCraft the list is `git ls-files`. In an unpacked source ZIP it is
// the source-files.txt that package-source.mjs wrote into that archive.
import { execFile } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const MANIFEST_NAME = 'source-files.txt';
export const MANIFEST_HEADER = '# Files included in the ScoreCraft source ZIP, one per line.';

function git(root, args) {
  return run('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
}

function publicSourceList(origin, files) {
  if (!files.length) throw new Error(`The source archive list from ${origin} is empty.`);
  const found = files.filter((name) => /(^|\/)(\.data|evidence)(\/|$)|(^|\/)\.env/.test(name));
  if (found.length) throw new Error(`The source archive list includes private paths:\n  ${found.join('\n  ')}`);
  return { origin, files };
}

async function isRepositoryRoot(root) {
  try {
    const top = (await git(root, ['rev-parse', '--show-toplevel'])).stdout.trim();
    return (await realpath(top)) === root;
  } catch {
    return false;
  }
}

// `git ls-files` names paths in the index, but the archive reads bytes from the working tree.
// With requireClean, uncommitted changes to tracked files stop packaging so the archive matches a commit.
export async function listSourceFiles(root, { requireClean = false } = {}) {
  if (await isRepositoryRoot(root)) {
    if (requireClean) {
      const changed = (await git(root, ['status', '--porcelain', '--untracked-files=no'])).stdout
        .split('\n')
        .filter(Boolean);
      if (changed.length) {
        throw new Error(
          `Tracked files have uncommitted changes, so the archive would not match a commit:\n${changed
            .slice(0, 20)
            .map((line) => `  ${line}`)
            .join('\n')}\nCommit or stash them, or pass --allow-dirty.`,
        );
      }
    }
    // -z keeps unusual file names intact. Plain code-unit order keeps archives reproducible.
    const files = (await git(root, ['ls-files', '--deduplicate', '-z'])).stdout.split('\0').filter(Boolean);
    files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return publicSourceList('git ls-files', files);
  }
  let text;
  try {
    text = await readFile(path.join(root, MANIFEST_NAME), 'utf8');
  } catch (error) {
    throw new Error(`Not a git checkout of ScoreCraft and no ${MANIFEST_NAME} from a source archive.`, {
      cause: error,
    });
  }
  const files = text.split(/\r?\n/).filter((line) => line && !line.startsWith('#'));
  if (new Set(files).size !== files.length) throw new Error(`Duplicate paths in ${MANIFEST_NAME}.`);
  return publicSourceList(MANIFEST_NAME, files);
}
