#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import {
  copyFile,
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
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));
const cacheDir = join(project, '.tools', 'downloads');
const externalCache = process.env.SCORECRAFT_OMR_CACHE;
const version = '5.11.0';
// Upstream GitHub image SHA-256 and full SHA-256 CodeDirectory hash of the bundled app.
const macAssets = new Map([
  [
    'arm64',
    [
      'arm64',
      '17491af8b6d40153b031dd1f0815e37213f0999ef23f10586af46706e59b2eb6',
      '710c5a45f2216c89091bb8421ab110a6ed9aa52e6e972ae584e313a3cf97a20b',
    ],
  ],
  [
    'x64',
    [
      'x86_64',
      '11794424c6f1698617836a77d2c5818c46405a3fe7388281c623c4e383fa33cb',
      '8b587cd6c7c5cde2fda8057572030dfec3e0c9ea1d4b3e4c06a5420d49af815c',
    ],
  ],
]);
const audiverisSource = `https://github.com/Audiveris/audiveris/tree/${version}`;
const tessdataRevision = 'ced78752cc61322fb554c280d13360b35b8684e4';
const tessdataSource = `https://raw.githubusercontent.com/tesseract-ocr/tessdata/${tessdataRevision}`;
const model = {
  name: 'eng.traineddata',
  url: `${tessdataSource}/eng.traineddata`,
  sha256: 'daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047',
};
const modelSourceNotice = `Tesseract English legacy + LSTM model (Apache-2.0)\n${model.url}\nSHA256 ${model.sha256}\n`;
const tessdataLicense = {
  name: 'tessdata-LICENSE.txt',
  url: `${tessdataSource}/LICENSE`,
  sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
const audiverisLicense = {
  name: 'Audiveris-AGPL-3.0.txt',
  url: `https://raw.githubusercontent.com/Audiveris/audiveris/${version}/LICENSE`,
  sha256: '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
};
const bundle = 'Audiveris.app';
const app = `${bundle}/Contents/app`;
const javaHome = `${bundle}/Contents/runtime/Contents/Home`;
const java = `${javaHome}/bin/java`;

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

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

async function checkedAsset(asset, scratch, extraCachePaths = []) {
  const destination = join(scratch, asset.name);
  const candidates = [join(cacheDir, asset.name), ...extraCachePaths];
  if (externalCache) candidates.unshift(join(externalCache, asset.name));
  for (const candidate of candidates) {
    const stat = await lstat(candidate).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat?.isFile()) continue;
    // Verify the private copy, not a shared path which may be replaced before use.
    await copyFile(candidate, destination);
    if ((await sha256(destination)) === asset.sha256) {
      console.log(`Verified cached ${asset.name} (${asset.sha256})`);
      return destination;
    }
    console.warn(`Ignoring cache with incorrect SHA-256: ${candidate}`);
  }
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${asset.url}`);
  await pipeline(response.body, createWriteStream(destination));
  if ((await sha256(destination)) !== asset.sha256) throw new Error(`SHA-256 mismatch: ${asset.url}`);
  await mkdir(cacheDir, { recursive: true });
  await copyFile(destination, join(cacheDir, asset.name), constants.COPYFILE_EXCL).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  console.log(`Verified downloaded ${asset.name} (${asset.sha256})`);
  return destination;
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

async function copyApp(image, destination) {
  const mount = await mkdtemp(join(await realpath(tmpdir()), 'scorecraft-omr-mount-'));
  let mounted = false;
  try {
    await run(
      '/usr/bin/hdiutil',
      ['attach', image, '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount],
      'Y\n',
    );
    mounted = true;
    const source = join(mount, bundle);
    if (!(await lstat(source)).isDirectory()) throw new Error(`Expected ${bundle} in the verified disk image`);
    // Do not copy the DMG root (it includes an absolute /Applications symlink).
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

async function verifyApp(stage, nativeArch, appHash) {
  const root = join(stage, bundle);
  if (!(await lstat(root)).isDirectory()) throw new Error(`Missing ${bundle}`);
  await checkBundleLinks(root);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', root]);
  const { stderr } = await run('/usr/bin/codesign', ['--display', '-vvv', root]);
  if (!stderr.split('\n').includes(`CandidateCDHashFull sha256=${appHash}`)) {
    throw new Error('Upstream Audiveris code signature does not match the pinned release');
  }
  const javaArch = (await run('/usr/bin/lipo', ['-archs', join(stage, java)])).stdout.trim();
  if (javaArch !== nativeArch) throw new Error(`Expected Java ${nativeArch}, got ${javaArch}`);
  return readEngine(stage, nativeArch);
}

async function verifyExisting(stage, manifest, nativeArch, appHash) {
  const contents = {
    '': [bundle, 'engine.json', 'licenses', 'stage.json', 'tessdata'],
    licenses: [audiverisLicense.name],
    tessdata: [model.name, 'LICENSE', 'SOURCE.txt'],
  };
  for (const [directory, files] of Object.entries(contents)) {
    const dir = join(stage, directory);
    if (!(await lstat(dir)).isDirectory() || (await readdir(dir)).sort().join('\n') !== files.sort().join('\n')) {
      throw new Error(`Unexpected existing staging contents: ${dir}`);
    }
  }
  const engine = await verifyApp(stage, nativeArch, appHash);
  for (const [path, expected] of [
    ['stage.json', `${JSON.stringify(manifest, null, 2)}\n`],
    ['engine.json', `${JSON.stringify(engine, null, 2)}\n`],
    ['tessdata/SOURCE.txt', modelSourceNotice],
  ]) {
    const file = join(stage, path);
    if (!(await lstat(file)).isFile() || (await readFile(file, 'utf8')) !== expected) {
      throw new Error(`Unexpected existing staging file: ${file}`);
    }
  }
  for (const [path, hash] of [
    [`tessdata/${model.name}`, model.sha256],
    ['tessdata/LICENSE', tessdataLicense.sha256],
    [`licenses/${audiverisLicense.name}`, audiverisLicense.sha256],
  ]) {
    const file = join(stage, path);
    if (!(await lstat(file)).isFile() || (await sha256(file)) !== hash) {
      throw new Error(`Cannot verify existing staging file: ${file}`);
    }
  }
}

async function main() {
  const [output, arch = process.arch, ...extra] = process.argv.slice(2);
  const target = macAssets.get(arch);
  if (!output || !isAbsolute(output) || !target || extra.length) {
    throw new Error('Usage: node scripts/desktop/stage-mac-omr.mjs <absolute output dir> [arm64|x64]');
  }
  if (process.platform !== 'darwin') throw new Error('macOS is required to stage Mac disk images');
  const [nativeArch, dmgHash, appHash] = target;
  const dmgName = `Audiveris-${version}-macosx-${nativeArch}.dmg`;
  const dmg = {
    name: dmgName,
    url: `https://github.com/Audiveris/audiveris/releases/download/${version}/${dmgName}`,
    sha256: dmgHash,
  };
  const manifest = {
    platform: 'darwin',
    arch,
    audiverisVersion: version,
    audiveris: { ...dmg, source: audiverisSource, license: audiverisLicense },
    englishModel: { ...model, license: tessdataLicense },
  };
  const canonicalOutput = resolve(output);
  if (dirname(canonicalOutput) === canonicalOutput) throw new Error('Refusing to stage at filesystem root');
  const parent = dirname(canonicalOutput);
  await mkdir(parent, { recursive: true });
  const outputPath = join(await realpath(parent), basename(canonicalOutput));
  const existing = await lstat(outputPath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing && !existing.isDirectory()) throw new Error(`Not a real output directory: ${outputPath}`);
  if (existing && (await readdir(outputPath)).length) {
    await verifyExisting(outputPath, manifest, nativeArch, appHash);
    console.log(`Verified existing Audiveris ${version} (${arch}) at ${outputPath}`);
    return;
  }

  const scratch = await mkdtemp(join(await realpath(parent), '.scorecraft-omr-stage-'));
  try {
    const stage = join(scratch, 'omr');
    await mkdir(join(stage, 'tessdata'), { recursive: true });
    await mkdir(join(stage, 'licenses'));
    const image = await checkedAsset(dmg, scratch);
    await copyApp(image, join(stage, bundle));
    const engine = await verifyApp(stage, nativeArch, appHash);
    const localTessdata = join(project, '.tools', 'audiveris', 'tessdata');
    await copyFile(
      await checkedAsset(model, scratch, [join(localTessdata, model.name)]),
      join(stage, 'tessdata', model.name),
    );
    await copyFile(
      await checkedAsset(tessdataLicense, scratch, [join(localTessdata, 'LICENSE')]),
      join(stage, 'tessdata', 'LICENSE'),
    );
    await writeFile(join(stage, 'tessdata', 'SOURCE.txt'), modelSourceNotice);
    await copyFile(
      await checkedAsset(audiverisLicense, scratch, [join(project, 'LICENSE')]),
      join(stage, 'licenses', audiverisLicense.name),
    );
    await writeFile(join(stage, 'engine.json'), `${JSON.stringify(engine, null, 2)}\n`);
    await writeFile(join(stage, 'stage.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    await rename(stage, outputPath);
    console.log(`Staged verified Audiveris ${version} (${arch}) at ${outputPath}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[stage-mac-omr] ${error.message}`);
  process.exitCode = 1;
});
