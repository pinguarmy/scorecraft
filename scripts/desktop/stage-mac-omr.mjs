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
import { OVERLAY_JAR, audiverisOverlay, buildAudiverisOverlay, installBuildJdk } from './audiveris-overlay.mjs';
import { assertJaiCoreOmitted, audiverisOmissions, omitJaiCoreFromApp } from './jai-omission.mjs';
import { installJavaRuntime, javaDistribution, verifyJavaRuntime } from './java-distribution.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const cacheDir = join(project, '.tools', 'downloads');
const externalCache = process.env.SCORECRAFT_OMR_CACHE;
const version = '5.11.0';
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
const upstreamApp = `${bundle}/Contents/app`;
const upstreamJava = `${bundle}/Contents/runtime/Contents/Home/bin/java`;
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

async function readEngine(stage, nativeArch, appPath = app, javaPath = java) {
  const cfg = await readFile(join(stage, appPath, 'Audiveris.cfg'), 'utf8');
  const lines = cfg.split(/\r?\n/);
  if (!lines.includes('app.mainclass=Audiveris')) throw new Error('Unexpected Java main class in Audiveris.cfg');
  const classpath = lines
    .filter((line) => line.startsWith('app.classpath='))
    .map((line) => {
      const match = /^app\.classpath=\$APPDIR\/([a-zA-Z0-9._-]+\.jar)$/.exec(line);
      if (!match) throw new Error(`Unexpected classpath entry: ${line}`);
      return `${appPath}/${match[1]}`;
    });
  if (
    classpath[0] !== `${appPath}/audiveris.jar` ||
    !['tesseract', 'leptonica'].every((name) =>
      classpath.some((entry) => basename(entry).startsWith(`${name}-`) && entry.endsWith(`-macosx-${nativeArch}.jar`)),
    )
  )
    throw new Error('Upstream classpath is missing Audiveris or native OCR jars');
  for (const jar of classpath) {
    if (!(await lstat(join(stage, jar))).isFile()) throw new Error(`Missing classpath file: ${jar}`);
  }
  return { java: javaPath, classpath };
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

async function verifyRuntime(stage, target, nativeArch, requireSourceNotice = true) {
  await verifyJavaRuntime(target, join(stage, javaHome), { requireSourceNotice });
  await checkBundleLinks(join(stage, javaHome));
  for (const relativeFile of [java, libjvm]) {
    const file = join(stage, relativeFile);
    await verifyMachO(file, nativeArch);
    await run('/usr/bin/codesign', ['--verify', '--strict', file]);
  }
}

async function verifyConfig(appDir, expected) {
  const cfg = join(appDir, 'Audiveris.cfg');
  if (!(await lstat(cfg)).isFile() || (await sha256(cfg)) !== expected) {
    throw new Error(`Unexpected Audiveris config SHA-256: ${cfg}`);
  }
}

async function verifyExisting(stage, manifest, [nativeArch, , appHash, pristineCfgHash, omittedCfgHash]) {
  const legacy = !manifest.java;
  const contents = {
    '': [...(legacy ? [bundle] : [app, javaHome]), 'engine.json', 'licenses', 'stage.json', 'tessdata'],
    licenses: [audiverisLicense.name],
    tessdata: [model.name, 'LICENSE', 'SOURCE.txt'],
  };
  for (const [directory, files] of Object.entries(contents)) {
    const dir = join(stage, directory);
    if (!(await lstat(dir)).isDirectory() || (await readdir(dir)).sort().join('\n') !== files.sort().join('\n')) {
      throw new Error(`Unexpected existing staging contents: ${dir}`);
    }
  }
  let engine;
  if (legacy) {
    await verifyVendorApp(stage, nativeArch, appHash);
    engine = await readEngine(stage, nativeArch, upstreamApp, upstreamJava);
  } else {
    const appDir = join(stage, app);
    await checkBundleLinks(appDir);
    await verifyConfig(appDir, manifest.audiverisOmissions ? omittedCfgHash : pristineCfgHash);
    if (manifest.audiverisOmissions) await assertJaiCoreOmitted(appDir);
    await verifyRuntime(stage, `darwin-${manifest.arch}`, nativeArch, !!manifest.java.sourceAsset);
    engine = await readEngine(stage, nativeArch);
    if (manifest.audiverisOverlay) {
      const overlay = join(stage, manifest.audiverisOverlay.path);
      if (!(await lstat(overlay)).isFile() || (await sha256(overlay)) !== manifest.audiverisOverlay.sha256) {
        throw new Error(`Cannot verify the Audiveris overlay: ${overlay}`);
      }
      engine.classpath.unshift(manifest.audiverisOverlay.path);
    }
  }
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
  const [nativeArch, dmgHash, appHash, pristineCfgHash, omittedCfgHash] = target;
  const dmgName = `Audiveris-${version}-macosx-${nativeArch}.dmg`;
  const dmg = {
    name: dmgName,
    url: `https://github.com/Audiveris/audiveris/releases/download/${version}/${dmgName}`,
    sha256: dmgHash,
  };
  const targetName = `darwin-${arch}`;
  const legacyManifest = {
    platform: 'darwin',
    arch,
    audiverisVersion: version,
    audiveris: { ...dmg, source: audiverisSource, license: audiverisLicense },
    englishModel: { ...model, license: tessdataLicense },
  };
  const javaReceipt = javaDistribution(targetName);
  const priorJavaReceipt = { ...javaReceipt };
  delete priorJavaReceipt.sourceAsset;
  const preNoticeManifest = { ...legacyManifest, java: priorJavaReceipt };
  const previousManifest = { ...legacyManifest, java: javaReceipt };
  const omissionManifest = { ...previousManifest, audiverisOmissions };
  // The overlay hash is known once it is built; an existing stage states its own and is checked against it.
  const overlayReceipt = { path: `${app}/${OVERLAY_JAR}`, source: audiverisOverlay('darwin') };
  const withOverlay = (overlaySha256) => ({
    ...omissionManifest,
    audiverisOverlay: { ...overlayReceipt, sha256: overlaySha256 },
  });
  const canonicalOutput = resolve(output);
  if (dirname(canonicalOutput) === canonicalOutput) throw new Error('Refusing to stage at filesystem root');
  const parent = dirname(canonicalOutput);
  await mkdir(parent, { recursive: true });
  const outputPath = join(await realpath(parent), basename(canonicalOutput));
  const existing = await lstat(outputPath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing && !existing.isDirectory()) throw new Error(`Not a real output directory: ${outputPath}`);
  let replaceManifest;
  if (existing && (await readdir(outputPath)).length) {
    const marker = join(outputPath, 'stage.json');
    const entry = await lstat(marker).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    const markerContent = entry?.isFile() ? await readFile(marker, 'utf8') : null;
    replaceManifest = [legacyManifest, preNoticeManifest, previousManifest, omissionManifest].find(
      (oldManifest) => markerContent === `${JSON.stringify(oldManifest, null, 2)}\n`,
    );
    let stated;
    try {
      stated = JSON.parse(markerContent ?? 'null');
    } catch {
      stated = null;
    }
    const { audiverisOverlay: statedOverlay, ...statedRest } = stated ?? {};
    // A stage whose overlay came from other patches is verified as it is, then rebuilt.
    if (
      !replaceManifest &&
      statedOverlay &&
      JSON.stringify(statedRest) === JSON.stringify(omissionManifest) &&
      JSON.stringify(statedOverlay.source) !== JSON.stringify(overlayReceipt.source)
    ) {
      replaceManifest = stated;
    }
    await verifyExisting(outputPath, replaceManifest ?? withOverlay(statedOverlay?.sha256), target);
    if (!replaceManifest) {
      console.log(`Verified existing Audiveris ${version} (${arch}) at ${outputPath}`);
      return;
    }
  }

  const scratch = await mkdtemp(join(await realpath(parent), '.scorecraft-omr-stage-'));
  try {
    const stage = join(scratch, 'omr');
    await mkdir(join(stage, 'tessdata'), { recursive: true });
    await mkdir(join(stage, 'licenses'));
    const image = await checkedAsset(dmg, scratch);
    const appDir = join(stage, app);
    await copyApp(image, appDir, nativeArch, appHash);
    await verifyConfig(appDir, pristineCfgHash);
    await omitJaiCoreFromApp(appDir);
    await verifyConfig(appDir, omittedCfgHash);
    await installJavaRuntime(targetName, join(stage, javaHome), scratch);
    await verifyRuntime(stage, targetName, nativeArch);
    const engine = await readEngine(stage, nativeArch);
    const overlayPath = await buildAudiverisOverlay({
      omrRoot: stage,
      jar: overlayReceipt.path,
      classpath: engine.classpath,
      platform: 'darwin',
      jdkBin: await installBuildJdk(scratch),
    });
    engine.classpath.unshift(overlayPath);
    const manifest = withOverlay(await sha256(join(stage, overlayPath)));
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
    const current = await lstat(outputPath).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (current?.dev !== existing?.dev || current?.ino !== existing?.ino) {
      throw new Error(`OMR output changed while staging: ${outputPath}`);
    }
    const backup = `${scratch}-previous`;
    if (replaceManifest) {
      await verifyExisting(outputPath, replaceManifest, target);
      await rename(outputPath, backup);
    }
    try {
      await rename(stage, outputPath);
    } catch (error) {
      if (replaceManifest) await rename(backup, outputPath);
      throw error;
    }
    if (replaceManifest) await rm(backup, { recursive: true, force: true });
    console.log(`Staged verified Audiveris ${version} (${arch}) at ${outputPath}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[stage-mac-omr] ${error.message}`);
  process.exitCode = 1;
});
