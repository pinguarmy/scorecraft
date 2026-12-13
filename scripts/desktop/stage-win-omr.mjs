#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse, resolve } from 'node:path';
import { promisify } from 'node:util';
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
import { buildWindowsLauncher } from './build-windows-launcher.mjs';
import { audiverisOmissions, omitJaiCoreFromApp } from './jai-omission.mjs';
import { installJavaRuntime, javaDistribution } from './java-distribution.mjs';
import { buildWindowsAudiverisOverlay, windowsAudiverisOverlay } from './patch-win-audiveris.mjs';

const exec = promisify(execFile);
const MSI_NAME = `Audiveris-${AUDIVERIS_VERSION}-windows-x86_64.msi`;
const MSI = {
  name: MSI_NAME,
  url: `${AUDIVERIS_DOWNLOAD}/${MSI_NAME}`,
  sha256: 'ac221b0d39a90e32b7f43dbf9f5d5a45ff8b5424076af21b65278955688dac71',
};
const JAVA = 'java/bin/java.exe';
const LAUNCHER = 'bin/scorecraft-omr.exe';
const VENDOR_APP_JAR = 'app/audiveris.jar';
const VENDOR_APP_SHA256 = '47d8e482d6566ebb64d5e8bd121f6a381ca8cef27521000b861885a19413b428';
const TARGET = 'win32-x64';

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
  const info = await lstat(path).catch(() => null);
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
  if (
    !lines.includes('app.mainclass=Audiveris') ||
    !lines.includes(`java-options=-Djpackage.app-version=${AUDIVERIS_VERSION}`)
  ) {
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
  await fetchPinned(ENGLISH_MODEL, join(tessdata, 'eng.traineddata'));
  await fetchPinned(ENGLISH_MODEL_LICENSE, join(tessdata, 'LICENSE'));
  await fetchPinned(AUDIVERIS_LICENSE, join(licenses, AUDIVERIS_LICENSE.name));
  await writeFile(join(tessdata, 'SOURCE.txt'), ENGLISH_MODEL_NOTICE);
  await writeFile(
    join(licenses, 'Audiveris-SOURCE.txt'),
    `Audiveris ${AUDIVERIS_VERSION} (AGPL-3.0)\nCorresponding Audiveris source: ${AUDIVERIS_SOURCE}\n` +
      `Official Windows x64 installer: ${MSI.url}\nSHA-256: ${MSI.sha256}\n` +
      'The unmodified upstream audiveris.jar is loaded after a Windows profile compatibility JAR.\n' +
      'The source and build script for that JAR are in the corresponding ScoreCraft v0.7.0 source release:\n' +
      'https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0\n' +
      'Bundled Java notices: ../java/legal/ and ../java/SCORECRAFT-SOURCE.txt\n' +
      'Dependency notices are preserved in the upstream jars under ../app/.\n',
  );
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
  await mkdir(dirname(output), { recursive: true });
  const workspace = await mkdtemp(join(dirname(output), `.${basename(output)}-stage-`));
  try {
    const msi = await fetchPinned(MSI, join(workspace, MSI_NAME));
    const extractDir = join(workspace, 'extract');
    await mkdir(extractDir);
    const upstream = await extractMsi(msi, extractDir);
    const appRoot = join(workspace, 'payload');
    const engine = await stageApp(upstream, appRoot);
    await installJavaRuntime(TARGET, join(appRoot, 'java'), workspace);
    await verifyJava(appRoot);
    const overlayPath = await buildWindowsAudiverisOverlay(appRoot, engine.classpath);
    const overlay = await requireFile(appRoot, overlayPath);
    const vendorJar = await requireFile(appRoot, VENDOR_APP_JAR);
    if ((await sha256File(vendorJar)) !== VENDOR_APP_SHA256) {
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
      version: AUDIVERIS_VERSION,
      installer: MSI,
      englishModel: ENGLISH_MODEL,
      java: javaDistribution(TARGET),
      launcher: { path: LAUNCHER, sha256: await sha256File(launcher) },
      audiverisOverlay: {
        path: overlayPath,
        sha256: await sha256File(overlay),
        vendorJar: VENDOR_APP_JAR,
        vendorJarSha256: VENDOR_APP_SHA256,
        source: windowsAudiverisOverlay,
      },
      audiverisOmissions,
    };
    await writeFile(join(appRoot, 'stage.json'), `${JSON.stringify(marker, null, 2)}\n`);
    await rm(output, { recursive: true, force: true });
    await rename(appRoot, output);
    console.log(
      `[stage-win-omr] Staged Audiveris ${AUDIVERIS_VERSION} (${TARGET}, ${engine.classpath.length} jars) at ${output}`,
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('[stage-win-omr]', error.message);
  process.exitCode = 1;
});
