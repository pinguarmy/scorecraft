#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ENGLISH_MODEL_SHA256, ENGLISH_MODEL_URL } from '../setup-audiveris.mjs';
import { buildWindowsLauncher } from './build-windows-launcher.mjs';
import { audiverisOmissions, omitJaiCoreFromApp } from './jai-omission.mjs';
import { installJavaRuntime, javaDistribution } from './java-distribution.mjs';
import { OVERLAY_JAR, audiverisOverlay, buildAudiverisOverlay } from './audiveris-overlay.mjs';

const exec = promisify(execFile);
const VERSION = '5.11.0';
const APP_SOURCE = 'https://github.com/Audiveris/audiveris/tree/9e1e55cd2746037d059345881c53e6a6754bffbd';
const MSI_NAME = `Audiveris-${VERSION}-windows-x86_64.msi`;
const MSI = {
  url: `https://github.com/Audiveris/audiveris/releases/download/${VERSION}/${MSI_NAME}`,
  sha256: 'ac221b0d39a90e32b7f43dbf9f5d5a45ff8b5424076af21b65278955688dac71',
};
const AUDIVERIS_LICENSE = {
  url: 'https://raw.githubusercontent.com/Audiveris/audiveris/9e1e55cd2746037d059345881c53e6a6754bffbd/LICENSE',
  sha256: '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
};
const MODEL = { url: ENGLISH_MODEL_URL, sha256: ENGLISH_MODEL_SHA256 };
const MODEL_LICENSE = {
  url: new URL('LICENSE', ENGLISH_MODEL_URL).href,
  sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
const CACHE_DIR = fileURLToPath(new URL('../../.tools/downloads/', import.meta.url));
const JAVA = 'java/bin/java.exe';
const LAUNCHER = 'bin/scorecraft-omr.exe';
const VENDOR_APP_JAR = 'app/audiveris.jar';
const VENDOR_APP_SHA256 = '47d8e482d6566ebb64d5e8bd121f6a381ca8cef27521000b861885a19413b428';
const TARGET = 'win32-x64';
const MARKER = 'stage.json';

async function statIfPresent(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function hashFile(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function download(asset, destination) {
  console.log(`[stage-win-omr] Downloading ${asset.url}`);
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${asset.url}`);
  await pipeline(response.body, createWriteStream(destination, { flags: 'wx' }));
  const actual = await hashFile(destination);
  if (actual !== asset.sha256) throw new Error(`SHA-256 mismatch for ${asset.url}: ${actual}`);
}

async function prepareMsi() {
  await mkdir(CACHE_DIR, { recursive: true });
  const cached = join(CACHE_DIR, MSI_NAME);
  const stat = await statIfPresent(cached);
  if (stat) {
    if (!stat.isFile() || (await hashFile(cached)) !== MSI.sha256) {
      throw new Error(`Cached installer failed SHA-256 verification; remove it and retry: ${cached}`);
    }
    return cached;
  }
  const temporary = await mkdtemp(join(CACHE_DIR, 'win-omr-download-'));
  try {
    const downloaded = join(temporary, MSI_NAME);
    await download(MSI, downloaded);
    await rename(downloaded, cached);
    return cached;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function extractMsi(msi, destination) {
  const options = { timeout: 180_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
  const program = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'msiexec.exe');
  // Administrative extraction copies files; it does not install Audiveris.
  await exec(program, ['/a', `"${msi}"`, '/qn', '/norestart', `TARGETDIR="${destination}"`], {
    ...options,
    windowsVerbatimArguments: true,
  });
  return join(destination, 'Audiveris');
}

async function requireFile(root, relative) {
  const path = join(root, relative);
  const info = await statIfPresent(path);
  if (!info?.isFile() || !info.size) throw new Error(`Missing or empty staged file: ${relative}`);
  return path;
}

async function assertPe64(path) {
  const file = await open(path);
  try {
    const dos = Buffer.alloc(64);
    const { bytesRead } = await file.read(dos, 0, dos.length, 0);
    if (bytesRead === dos.length && dos.toString('ascii', 0, 2) === 'MZ') {
      const pe = Buffer.alloc(26);
      const header = await file.read(pe, 0, pe.length, dos.readUInt32LE(0x3c));
      if (
        header.bytesRead === pe.length &&
        pe.readUInt32LE(0) === 0x4550 &&
        pe.readUInt16LE(4) === 0x8664 &&
        pe.readUInt16LE(24) === 0x20b
      )
        return;
    }
    throw new Error(`Expected a Windows x86-64 PE32+ binary: ${path}`);
  } finally {
    await file.close();
  }
}

async function stageApp(root, destination) {
  await omitJaiCoreFromApp(join(root, 'app'));
  const config = await readFile(await requireFile(root, 'app/Audiveris.cfg'), 'utf8');
  const lines = config.split(/\r?\n/);
  if (!lines.includes('app.mainclass=Audiveris') || !lines.includes(`java-options=-Djpackage.app-version=${VERSION}`)) {
    throw new Error('Unexpected Audiveris launcher configuration');
  }
  // Follow the launcher's order. A wildcard would leave duplicate dependency classes to chance.
  const classpath = lines
    .filter((line) => line.startsWith('app.classpath='))
    .map((line) => {
      const match = /^app\.classpath=\$APPDIR\\([\w.-]+\.jar)$/.exec(line);
      if (!match) throw new Error(`Unexpected Audiveris classpath entry: ${line}`);
      return `app/${match[1]}`;
    });
  if (
    classpath[0] !== VENDOR_APP_JAR ||
    new Set(classpath).size !== classpath.length ||
    !classpath.some((entry) => /^app\/tesseract-.*-windows-x86_64\.jar$/.test(entry)) ||
    !classpath.some((entry) => /^app\/leptonica-.*-windows-x86_64\.jar$/.test(entry))
  ) {
    throw new Error('Audiveris classpath is missing the main or Windows OCR jars, or contains duplicates');
  }
  // The extracted upstream runtime and launcher stay in scratch. Only use the
  // jpackage config to select and order the unmodified dependency JARs.
  await mkdir(join(destination, 'app'), { recursive: true });
  await Promise.all(
    classpath.map(async (relative) => copyFile(await requireFile(root, relative), join(destination, relative))),
  );
  return { java: JAVA, launcher: LAUNCHER, classpath };
}

async function verifyJava(root) {
  for (const binary of [JAVA, 'java/bin/server/jvm.dll']) {
    await assertPe64(await requireFile(root, binary));
  }
}

async function addNotices(root) {
  const tessdata = join(root, 'tessdata');
  const licenses = join(root, 'licenses');
  await mkdir(tessdata);
  await mkdir(licenses);
  await download(MODEL, join(tessdata, 'eng.traineddata'));
  await download(MODEL_LICENSE, join(tessdata, 'LICENSE'));
  await download(AUDIVERIS_LICENSE, join(licenses, 'Audiveris-AGPL-3.0.txt'));
  await writeFile(
    join(tessdata, 'SOURCE.txt'),
    `Tesseract English legacy + LSTM model (Apache-2.0)\n${MODEL.url}\nSHA-256: ${MODEL.sha256}\n` +
      `License: ${MODEL_LICENSE.url}\nSHA-256: ${MODEL_LICENSE.sha256}\n`,
  );
  await writeFile(
    join(licenses, 'Audiveris-SOURCE.txt'),
    `Audiveris ${VERSION} (AGPL-3.0)\nCorresponding Audiveris source: ${APP_SOURCE}\n` +
      `Official Windows x64 installer: ${MSI.url}\nSHA-256: ${MSI.sha256}\n` +
      `The unmodified upstream audiveris.jar is loaded after ${OVERLAY_JAR}, which holds Audiveris classes\n` +
      'patched by ScoreCraft: Windows profile folders, and fixes that keep pages of messy scans.\n' +
      'The patches and build script for that JAR are in the corresponding ScoreCraft source release.\n' +
      'Bundled Java notices: ../java/legal/ and ../java/SCORECRAFT-SOURCE.txt\n' +
      'Dependency notices are preserved in the upstream jars under ../app/.\n',
  );
}

async function checkOutput(output) {
  const info = await statIfPresent(output);
  if (!info) return false;
  if (info.isDirectory()) {
    if (!(await readdir(output)).length) return true;
    const markerPath = join(output, MARKER);
    if ((await statIfPresent(markerPath))?.isFile()) {
      const marker = JSON.parse(await readFile(markerPath, 'utf8'));
      if (marker.target === TARGET && marker.engine === 'Audiveris') return true;
    }
  }
  throw new Error(`Refusing to replace a non-stage path: ${output}`);
}

async function main() {
  const [outputArgument, arch = 'x64', ...extra] = process.argv.slice(2);
  if (!outputArgument || !isAbsolute(outputArgument) || extra.length) {
    throw new Error('Usage: node scripts/desktop/stage-win-omr.mjs <absolute output dir> [x64]');
  }
  if (arch !== 'x64') throw new Error(`Unsupported Windows OMR architecture: ${arch} (expected x64)`);
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error(
      'Staging the Windows OMR package requires a native x64 Windows Node.js host and MSVC with the Windows SDK.',
    );
  }
  const output = resolve(outputArgument);
  if (output === parse(output).root) throw new Error('Refusing to stage into the filesystem root');
  await checkOutput(output);
  await mkdir(dirname(output), { recursive: true });
  const workspace = await mkdtemp(join(dirname(output), `.${basename(output)}-stage-`));
  let removeWorkspace = true;
  try {
    const msi = await prepareMsi();
    const extractDir = join(workspace, 'extract');
    await mkdir(extractDir);
    const upstream = await extractMsi(msi, extractDir);
    const appRoot = join(workspace, 'payload');
    const engine = await stageApp(upstream, appRoot);
    await installJavaRuntime(TARGET, join(appRoot, 'java'), workspace);
    await verifyJava(appRoot);
    // The bundled Microsoft JDK compiles the overlay; Windows ships a full JDK.
    const overlayPath = await buildAudiverisOverlay({
      omrRoot: appRoot,
      jar: `app/${OVERLAY_JAR}`,
      classpath: engine.classpath,
      platform: 'win32',
      jdkBin: join(appRoot, 'java', 'bin'),
    });
    const overlay = await requireFile(appRoot, overlayPath);
    const vendorJar = await requireFile(appRoot, VENDOR_APP_JAR);
    if ((await hashFile(vendorJar)) !== VENDOR_APP_SHA256) {
      throw new Error('The original Audiveris JAR changed while staging the compatibility overlay');
    }
    engine.classpath.unshift(overlayPath);
    await buildWindowsLauncher(appRoot);
    const launcher = await requireFile(appRoot, LAUNCHER);
    await assertPe64(launcher);
    await addNotices(appRoot);
    await writeFile(join(appRoot, 'engine.json'), `${JSON.stringify(engine, null, 2)}\n`);
    const marker = {
      target: TARGET,
      engine: 'Audiveris',
      version: VERSION,
      installer: MSI,
      englishModel: MODEL,
      java: javaDistribution(TARGET),
      launcher: { path: LAUNCHER, sha256: await hashFile(launcher) },
      audiverisOverlay: {
        path: overlayPath,
        sha256: await hashFile(overlay),
        vendorJar: VENDOR_APP_JAR,
        vendorJarSha256: VENDOR_APP_SHA256,
        source: audiverisOverlay('win32'),
      },
      audiverisOmissions,
    };
    await writeFile(join(appRoot, MARKER), `${JSON.stringify(marker, null, 2)}\n`);
    const hadOutput = await checkOutput(output);
    const backup = join(workspace, 'previous');
    if (hadOutput) await rename(output, backup);
    try {
      await rename(appRoot, output);
    } catch (error) {
      if (hadOutput) {
        try {
          await rename(backup, output);
        } catch (restoreError) {
          removeWorkspace = false;
          throw new Error(`Could not restore previous output; it is at ${backup}`, {
            cause: restoreError,
          });
        }
      }
      throw error;
    }
    console.log(
      `[stage-win-omr] Staged Audiveris ${VERSION} (${TARGET}, ${engine.classpath.length} jars) at ${output}`,
    );
  } finally {
    if (removeWorkspace) await rm(workspace, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('[stage-win-omr]', error.message);
  process.exitCode = 1;
});
