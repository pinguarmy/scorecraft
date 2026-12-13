#!/usr/bin/env node
import { execFile } from 'node:child_process';
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fetchPinned, sha256File } from '../download.mjs';
import {
  AUDIVERIS_DOWNLOAD,
  AUDIVERIS_LICENSE,
  AUDIVERIS_SOURCE,
  AUDIVERIS_VERSION,
  ENGLISH_MODEL,
  ENGLISH_MODEL_LICENSE,
  ENGLISH_MODEL_NOTICE,
} from '../pins.mjs';
import { audiverisOmissions, omitJaiCoreFromApp } from './jai-omission.mjs';
import { installJavaRuntime, javaDistribution, verifyJavaRuntime } from './java-distribution.mjs';

// Per-architecture vendor image SHA-256, app CodeDirectory SHA-256, and cfg SHA-256 before/after JAI omission.
const macAssets = new Map([
  [
    'arm64',
    [
      'arm64',
      '17491af8b6d40153b031dd1f0815e37213f0999ef23f10586af46706e59b2eb6',
      '710c5a45f2216c89091bb8421ab110a6ed9aa52e6e972ae584e313a3cf97a20b',
      'a8293e2eaf7136575f55f4fcf131e9d8d13284682b71b2764c8d4edc4c14be35',
      'cac4b43f5c7335019567f5e77594d0557edf4a0b5a5e907ec38a4d74b26ac81c',
    ],
  ],
  [
    'x64',
    [
      'x86_64',
      '11794424c6f1698617836a77d2c5818c46405a3fe7388281c623c4e383fa33cb',
      '8b587cd6c7c5cde2fda8057572030dfec3e0c9ea1d4b3e4c06a5420d49af815c',
      'e386143143b2a6130c1122d74886a3b39829f728e282507481d4af9ba488569f',
      '53ca994b35c4ce300dd79255e442484265b6765c8ba2f623b8c0694e52845135',
    ],
  ],
]);
const bundle = 'Audiveris.app';
const upstreamApp = `${bundle}/Contents/app`;
const app = 'lib';
const javaHome = 'java';
const java = `${javaHome}/bin/java`;
const libjvm = `${javaHome}/lib/server/libjvm.dylib`;

function run(file, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout: 90_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${file} failed: ${stderr.trim() || error.message}`));
      else resolve({ stdout, stderr });
    });
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    child.stdin.end(input);
  });
}

function isWithin(root, target) {
  const path = relative(root, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function checkBundleLinks(root, dir = root) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await checkBundleLinks(root, path);
    else if (entry.isSymbolicLink()) {
      const link = await readlink(path);
      if (isAbsolute(link) || !isWithin(root, resolve(dir, link)) || !isWithin(root, await realpath(path))) {
        throw new Error(`Unsafe symlink in upstream app: ${relative(root, path)}`);
      }
    } else if (!entry.isFile()) throw new Error(`Unexpected file type: ${relative(root, path)}`);
  }
}

async function copyApp(image, destination, nativeArch, appHash) {
  const mount = await mkdtemp(join(await realpath(tmpdir()), 'scorecraft-omr-mount-'));
  let mounted = false;
  try {
    await run(
      '/usr/bin/hdiutil',
      ['attach', image, '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount],
      'Y\n',
    );
    mounted = true;
    await verifyVendorApp(mount, nativeArch, appHash);
    const source = join(mount, upstreamApp);
    if (!(await lstat(source)).isDirectory()) throw new Error('Missing Audiveris application payload');
    // Keep the application payload and its resources, not the jpackage wrapper or its Azul JVM.
    await checkBundleLinks(source);
    await cp(source, destination, { recursive: true, verbatimSymlinks: true });
  } finally {
    if (mounted) await run('/usr/bin/hdiutil', ['detach', mount]);
    // Never recursively remove a mount point, including after a failed attach.
    await rmdir(mount).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function readEngine(stage, nativeArch) {
  const cfg = await readFile(join(stage, app, 'Audiveris.cfg'), 'utf8');
  const lines = cfg.split(/\r?\n/);
  if (!lines.includes('app.mainclass=Audiveris')) throw new Error('Unexpected Java main class in Audiveris.cfg');
  const classpath = lines
    .filter((line) => line.startsWith('app.classpath='))
    .map((line) => {
      const match = /^app\.classpath=\$APPDIR\/([a-zA-Z0-9._-]+\.jar)$/.exec(line);
      if (!match) throw new Error(`Unexpected classpath entry: ${line}`);
      return `${app}/${match[1]}`;
    });
  if (
    classpath[0] !== `${app}/audiveris.jar` ||
    !['tesseract', 'leptonica'].every((name) =>
      classpath.some((entry) => basename(entry).startsWith(`${name}-`) && entry.endsWith(`-macosx-${nativeArch}.jar`)),
    )
  )
    throw new Error('Upstream classpath is missing Audiveris or native OCR jars');
  for (const jar of classpath) {
    if (!(await lstat(join(stage, jar))).isFile()) throw new Error(`Missing classpath file: ${jar}`);
  }
  return { java, classpath };
}

async function verifyMachO(file, nativeArch) {
  const { stdout } = await run('/usr/bin/lipo', ['-archs', file]);
  if (stdout.trim() !== nativeArch) throw new Error(`Expected ${nativeArch} Mach-O at ${file}, got ${stdout.trim()}`);
}

async function verifyVendorApp(stage, nativeArch, appHash) {
  const root = join(stage, bundle);
  if (!(await lstat(root)).isDirectory()) throw new Error(`Missing ${bundle}`);
  await checkBundleLinks(root);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', root]);
  const { stderr } = await run('/usr/bin/codesign', ['--display', '-vvv', root]);
  if (!stderr.split('\n').includes(`CandidateCDHashFull sha256=${appHash}`)) {
    throw new Error('Upstream Audiveris code signature does not match the pinned release');
  }
  await verifyMachO(join(stage, bundle, 'Contents/MacOS/Audiveris'), nativeArch);
}

async function verifyRuntime(stage, target, nativeArch) {
  await verifyJavaRuntime(target, join(stage, javaHome));
  await checkBundleLinks(join(stage, javaHome));
  for (const relativeFile of [java, libjvm]) {
    const file = join(stage, relativeFile);
    await verifyMachO(file, nativeArch);
    await run('/usr/bin/codesign', ['--verify', '--strict', file]);
  }
}

async function verifyConfig(appDir, expected) {
  const cfg = join(appDir, 'Audiveris.cfg');
  if (!(await lstat(cfg)).isFile() || (await sha256File(cfg)) !== expected) {
    throw new Error(`Unexpected Audiveris config SHA-256: ${cfg}`);
  }
}

async function main() {
  const [output, arch = process.arch, ...extra] = process.argv.slice(2);
  const target = macAssets.get(arch);
  if (!output || !isAbsolute(output) || !target || extra.length) {
    throw new Error('Usage: node scripts/desktop/stage-mac-omr.mjs <absolute output dir> [arm64|x64]');
  }
  if (process.platform !== 'darwin') throw new Error('macOS is required to stage Mac disk images');
  const [nativeArch, dmgHash, appHash, pristineCfgHash, omittedCfgHash] = target;
  const dmgName = `Audiveris-${AUDIVERIS_VERSION}-macosx-${nativeArch}.dmg`;
  const dmg = { name: dmgName, url: `${AUDIVERIS_DOWNLOAD}/${dmgName}`, sha256: dmgHash };
  const targetName = `darwin-${arch}`;
  const manifest = {
    platform: 'darwin',
    arch,
    audiverisVersion: AUDIVERIS_VERSION,
    audiveris: { ...dmg, source: AUDIVERIS_SOURCE, license: AUDIVERIS_LICENSE },
    englishModel: { ...ENGLISH_MODEL, license: ENGLISH_MODEL_LICENSE },
    java: javaDistribution(targetName),
    audiverisOmissions,
  };
  const outputPath = resolve(output);
  if (dirname(outputPath) === outputPath) throw new Error('Refusing to stage at filesystem root');
  await mkdir(dirname(outputPath), { recursive: true });
  const parent = await realpath(dirname(outputPath));
  const scratch = await mkdtemp(join(parent, '.scorecraft-omr-stage-'));
  try {
    const stage = join(scratch, 'omr');
    await mkdir(join(stage, 'tessdata'), { recursive: true });
    await mkdir(join(stage, 'licenses'));
    const image = await fetchPinned(dmg, join(scratch, dmgName));
    const appDir = join(stage, app);
    await copyApp(image, appDir, nativeArch, appHash);
    await verifyConfig(appDir, pristineCfgHash);
    await omitJaiCoreFromApp(appDir);
    await verifyConfig(appDir, omittedCfgHash);
    await installJavaRuntime(targetName, join(stage, javaHome), scratch);
    await verifyRuntime(stage, targetName, nativeArch);
    const engine = await readEngine(stage, nativeArch);
    await fetchPinned(ENGLISH_MODEL, join(stage, 'tessdata', ENGLISH_MODEL.name));
    await fetchPinned(ENGLISH_MODEL_LICENSE, join(stage, 'tessdata', 'LICENSE'));
    await writeFile(join(stage, 'tessdata', 'SOURCE.txt'), ENGLISH_MODEL_NOTICE);
    await fetchPinned(AUDIVERIS_LICENSE, join(stage, 'licenses', AUDIVERIS_LICENSE.name));
    await writeFile(join(stage, 'engine.json'), `${JSON.stringify(engine, null, 2)}\n`);
    await writeFile(join(stage, 'stage.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    await rm(join(parent, basename(outputPath)), { recursive: true, force: true });
    await rename(stage, join(parent, basename(outputPath)));
    console.log(`Staged verified Audiveris ${AUDIVERIS_VERSION} (${arch}) at ${outputPath}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[stage-mac-omr] ${error.message}`);
  process.exitCode = 1;
});
