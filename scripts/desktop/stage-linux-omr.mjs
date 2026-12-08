#!/usr/bin/env node
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGLISH_MODEL_SHA256, ENGLISH_MODEL_URL } from '../setup-audiveris.mjs';
import { OVERLAY_JAR, audiverisOverlay, buildAudiverisOverlay, installBuildJdk } from './audiveris-overlay.mjs';
import { audiverisOmissions, omitJaiCoreFromApp } from './jai-omission.mjs';
import { installJavaRuntime, javaDistribution } from './java-distribution.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const version = '5.11.0';
const debName = `Audiveris-${version}-ubuntu22.04-x86_64.deb`;
const debUrl = `https://github.com/Audiveris/audiveris/releases/download/${version}/${debName}`;
const debSha = 'ae714594f40e54b1a4951fc3f914f08ae38fe5d07b7f2283b1a904fdb6e0a318';
const tessdataLicenseUrl = new URL('LICENSE', ENGLISH_MODEL_URL).href;
const tessdataLicenseSha = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';
const commit = '9e1e55cd2746037d059345881c53e6a6754bffbd';
const source = `https://github.com/Audiveris/audiveris/tree/${commit}`;
const audiverisLicenseName = 'Audiveris-AGPL-3.0.txt';
const audiverisLicenseUrl = `https://raw.githubusercontent.com/Audiveris/audiveris/${commit}/LICENSE`;
const audiverisLicenseSha = '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182';
const target = 'linux-x64';
const audiverisOverlaySource = audiverisOverlay('linux');
const markerName = 'stage.json';
const marker = {
  platform: 'linux',
  arch: 'x64',
  audiverisVersion: version,
  audiverisOmissions,
  java: javaDistribution(target),
  audiveris: {
    name: debName,
    url: debUrl,
    sha256: debSha,
    source,
    license: { name: audiverisLicenseName, url: audiverisLicenseUrl, sha256: audiverisLicenseSha },
  },
  englishModel: {
    name: 'eng.traineddata',
    url: ENGLISH_MODEL_URL,
    sha256: ENGLISH_MODEL_SHA256,
    license: { name: 'LICENSE', url: tessdataLicenseUrl, sha256: tessdataLicenseSha },
  },
};

async function existing(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function directory(path) {
  await mkdir(path).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (!(await lstat(path)).isDirectory()) throw new Error(`Expected a real directory: ${path}`);
  return path;
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function command(bin, args, stdout = 'inherit') {
  const child = spawn(bin, args, { stdio: ['ignore', stdout, 'inherit'] });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (status === 0) resolve();
      else reject(new Error(`${bin} failed (${signal || `exit ${status}`})`));
    });
  });
  return { child, done };
}

async function download(url, expected, path, scratch) {
  const local = await existing(path);
  if (local && (!local.isFile() || (await sha256(path)) !== expected)) {
    throw new Error(`Cached file failed SHA-256 verification: ${path}. Remove it and rerun staging.`);
  }
  if (local) return;
  const temporary = join(scratch, basename(path));
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
  await pipeline(response.body, createWriteStream(temporary, { flags: 'wx' }));
  if ((await sha256(temporary)) !== expected) throw new Error(`SHA-256 mismatch for ${url}`);
  await rename(temporary, path);
}

async function extractDeb(deb, output, scratch) {
  if (process.platform === 'linux') {
    try {
      await command('dpkg-deb', ['-x', deb, output]).done;
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  // macOS and other build hosts can extract the pinned zstd payload with libarchive.
  const tar = join(scratch, 'data.tar.zst');
  const { child, done } = command('ar', ['-p', deb, 'data.tar.zst'], 'pipe');
  await Promise.all([done, pipeline(child.stdout, createWriteStream(tar, { flags: 'wx' }))]);
  await command('bsdtar', ['-xf', tar, '-C', output]).done;
}

async function engineManifest(omr) {
  const app = 'audiveris/lib/app';
  const java = 'java/bin/java';
  const cfg = await readFile(join(omr, app, 'Audiveris.cfg'), 'utf8');
  if (!/^app\.mainclass=Audiveris\r?$/m.test(cfg)) throw new Error('Unexpected Audiveris main class');
  const classpath = cfg
    .split(/\r?\n/)
    .filter((line) => line.startsWith('app.classpath='))
    .map((line) => {
      const jar = /^app\.classpath=\$APPDIR\/([\w.-]+\.jar)$/.exec(line)?.[1];
      if (!jar) throw new Error(`Unexpected Audiveris classpath line: ${line}`);
      return `${app}/${jar}`;
    });
  if (
    classpath[0] !== `${app}/audiveris.jar` ||
    new Set(classpath).size !== classpath.length ||
    !['tesseract', 'leptonica'].every((lib) =>
      classpath.some((jar) => jar.startsWith(`${app}/${lib}-`) && jar.endsWith('-linux-x86_64.jar')),
    )
  ) {
    throw new Error('Audiveris classpath is missing a required Linux x64 library');
  }
  for (const file of classpath) {
    const metadata = await lstat(join(omr, file));
    if (!metadata.isFile() || !metadata.size) throw new Error(`Invalid engine file: ${file}`);
  }
  return { java, classpath };
}

async function main() {
  const [output, arch, ...extra] = process.argv.slice(2);
  const destination = join(root, '.desktop-stage', target, 'omr');
  if (!output || !isAbsolute(output) || resolve(output) !== destination || arch !== 'x64' || extra.length) {
    throw new Error(`Usage: node scripts/desktop/stage-linux-omr.mjs "${destination}" x64`);
  }
  const tools = await directory(join(root, '.tools'));
  const downloads = await directory(join(tools, 'downloads'));
  const stage = await directory(join(await directory(join(root, '.desktop-stage')), target));
  const prior = await existing(destination);
  if (prior) {
    const markerPath = join(destination, markerName);
    const priorMarker =
      prior.isDirectory() && (await existing(markerPath))?.isFile()
        ? JSON.parse(await readFile(markerPath, 'utf8'))
        : null;
    if (
      priorMarker?.platform !== marker.platform ||
      priorMarker?.arch !== marker.arch ||
      !priorMarker?.audiverisVersion
    ) {
      throw new Error(`Refusing to replace an unmarked Linux OMR stage: ${destination}`);
    }
  }
  const scratch = await mkdtemp(join(stage, '.omr-stage-'));
  try {
    const deb = join(downloads, debName);
    await download(debUrl, debSha, deb, scratch);
    const extraction = await directory(join(scratch, 'deb'));
    await extractDeb(deb, extraction, scratch);
    const omr = await directory(join(scratch, 'omr'));
    const extracted = join(extraction, 'opt', 'audiveris');
    const audiveris = await directory(join(omr, 'audiveris'));
    const audiverisLib = await directory(join(audiveris, 'lib'));
    // Copy only the application and its notices, not the upstream jpackage launcher or Azul runtime.
    const app = join(audiverisLib, 'app');
    await rename(join(extracted, 'lib', 'app'), app);
    await omitJaiCoreFromApp(app);
    await rename(join(extracted, 'share'), join(audiveris, 'share'));
    await installJavaRuntime(target, join(omr, 'java'), scratch);
    const tessdata = await directory(join(omr, 'tessdata'));
    const licenses = await directory(join(omr, 'licenses'));
    await Promise.all([
      download(ENGLISH_MODEL_URL, ENGLISH_MODEL_SHA256, join(tessdata, 'eng.traineddata'), scratch),
      download(tessdataLicenseUrl, tessdataLicenseSha, join(tessdata, 'LICENSE'), scratch),
      download(audiverisLicenseUrl, audiverisLicenseSha, join(licenses, audiverisLicenseName), scratch),
    ]);
    await writeFile(
      join(tessdata, 'SOURCE.txt'),
      `Tesseract English legacy + LSTM model, Apache-2.0\n${ENGLISH_MODEL_URL}\nSHA256 ${ENGLISH_MODEL_SHA256}\n`,
    );
    const upstreamNotice =
      `Audiveris ${version}, AGPL-3.0 (Ubuntu 22.04 x86_64)\n` +
      `Corresponding source: ${source}\nOfficial package: ${debUrl}\nSHA256 ${debSha}\n` +
      `Unused legacy dependencies omitted: ${audiverisOmissions.join(', ')}\n` +
      `ScoreCraft's patched Audiveris classes, loaded before audiveris.jar: audiveris/lib/app/${OVERLAY_JAR}\n` +
      'Bundled Temurin Java notices: java/legal/\nUpstream package copyright: audiveris/share/doc/copyright\n';
    await writeFile(join(omr, 'SOURCE.txt'), upstreamNotice);
    const manifest = await engineManifest(omr);
    const overlayPath = await buildAudiverisOverlay({
      omrRoot: omr,
      jar: `audiveris/lib/app/${OVERLAY_JAR}`,
      classpath: manifest.classpath,
      platform: 'linux',
      jdkBin: await installBuildJdk(scratch),
    });
    manifest.classpath.unshift(overlayPath);
    const audiverisOverlay = {
      path: overlayPath,
      sha256: await sha256(join(omr, overlayPath)),
      source: audiverisOverlaySource,
    };
    await writeFile(join(omr, 'engine.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(join(omr, markerName), `${JSON.stringify({ ...marker, audiverisOverlay }, null, 2)}\n`);

    // Compare the entry again before moving it; never overwrite a newly created or changed stage.
    const current = await existing(destination);
    if (current?.dev !== prior?.dev || current?.ino !== prior?.ino) {
      throw new Error(`Linux OMR stage changed while staging: ${destination}`);
    }
    const backup = `${scratch}-previous`;
    if (prior) await rename(destination, backup);
    try {
      await rename(omr, destination);
    } catch (error) {
      if (prior) await rename(backup, destination);
      throw error;
    }
    if (prior) await rm(backup, { recursive: true, force: true });
    console.log(
      `[stage-linux-omr] Audiveris ${version}: ${manifest.classpath.length} JARs, bundled JVM and English OCR staged in ${destination}`,
    );
  } finally {
    // scratch is the unique mkdtemp child of the checked project stage directory.
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[stage-linux-omr] ${error.message}`);
  process.exitCode = 1;
});
