import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE = 'app/src/main/java/org/audiveris/omr/WellKnowns.java';
const REVISION = '9e1e55cd2746037d059345881c53e6a6754bffbd';
export const windowsAudiverisOverlay = Object.freeze({
  jar: 'app/scorecraft-audiveris-compat.jar',
  upstream: `https://raw.githubusercontent.com/Audiveris/audiveris/${REVISION}/${SOURCE}`,
  upstreamCommit: REVISION,
  sourceSha256: '9eec44fc769aa9a27cdffde02c9186f655760b902a0007c12eefd3d3d8cef85b',
  patchedSourceSha256: '3844a6bb0c6606170640d51bdbee0d0a61426003a714d9a19e2af7414f7c05d3',
  patch: 'desktop/patches/audiveris-5.11.0-windows-profile.patch',
});
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function buildWindowsAudiverisOverlay(omrRoot, classpath) {
  const root = await realpath(omrRoot);
  const scratch = await realpath(await mkdtemp(path.join(root, '.audiveris-patch-')));
  const config = windowsAudiverisOverlay;
  try {
    const response = await fetch(config.upstream, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Could not fetch Audiveris patch base (HTTP ${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== config.sourceSha256) throw new Error('Audiveris patch base checksum mismatch');
    const source = path.join(scratch, SOURCE);
    await mkdir(path.dirname(source), { recursive: true });
    await writeFile(source, bytes.toString('utf8').replaceAll('\r\n', '\n'), { flag: 'wx' });
    // Ignore user Git settings (especially autocrlf) to produce an identical LF
    // source on every host. Refuse fuzzy or wrong-base changes via the checksum.
    const run = { cwd: scratch, windowsHide: true, timeout: 60_000 };
    execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', path.join(ROOT, config.patch)], {
      ...run,
      env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(scratch) },
    });
    if (hash(await readFile(source)) !== config.patchedSourceSha256) {
      throw new Error('Patched Audiveris source checksum mismatch');
    }
    const classes = path.join(scratch, 'classes');
    await mkdir(classes);
    const tool = (name) => path.join(root, 'java', 'bin', `${name}${process.platform === 'win32' ? '.exe' : ''}`);
    execFileSync(
      tool('javac'),
      [
        '-encoding',
        'UTF-8',
        '--release',
        '25',
        '-proc:none',
        '-classpath',
        classpath.map((item) => path.join(root, item)).join(path.delimiter),
        '-d',
        classes,
        source,
      ],
      run,
    );
    // The overlay contains only WellKnowns and its generated nested classes.
    // Do not update or repackage the upstream audiveris.jar.
    const packed = path.join(scratch, 'overlay.jar');
    execFileSync(
      tool('jar'),
      ['--create', '--file', packed, '--no-manifest', '--date=2026-04-01T00:00:00Z', '-C', classes, '.'],
      run,
    );
    await writeFile(path.join(root, config.jar), await readFile(packed), { flag: 'wx' });
    return config.jar;
  } finally {
    // Only remove the absolute, canonical scratch directory created above.
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
