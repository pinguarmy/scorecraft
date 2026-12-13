#!/usr/bin/env node
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPinned } from '../download.mjs';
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
import { installJavaRuntime, javaDistribution } from './java-distribution.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const debName = `Audiveris-${AUDIVERIS_VERSION}-ubuntu22.04-x86_64.deb`;
const deb = {
  name: debName,
  url: `${AUDIVERIS_DOWNLOAD}/${debName}`,
  sha256: 'ae714594f40e54b1a4951fc3f914f08ae38fe5d07b7f2283b1a904fdb6e0a318',
};
const target = 'linux-x64';
const marker = {
  platform: 'linux',
  arch: 'x64',
  audiverisVersion: AUDIVERIS_VERSION,
  audiverisOmissions,
  java: javaDistribution(target),
  audiveris: { ...deb, source: AUDIVERIS_SOURCE, license: AUDIVERIS_LICENSE },
  englishModel: { ...ENGLISH_MODEL, license: ENGLISH_MODEL_LICENSE },
};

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
  await mkdir(join(root, '.desktop-stage', target), { recursive: true });
  const scratch = await mkdtemp(join(root, '.desktop-stage', target, '.omr-stage-'));
  try {
    const debFile = await fetchPinned(deb, join(scratch, debName));
    const extraction = join(scratch, 'deb');
    await mkdir(extraction);
    await extractDeb(debFile, extraction, scratch);
    const omr = join(scratch, 'omr');
    const extracted = join(extraction, 'opt', 'audiveris');
    const audiveris = join(omr, 'audiveris');
    await mkdir(join(audiveris, 'lib'), { recursive: true });
    // Copy only the application and its notices, not the upstream jpackage launcher or Azul runtime.
    const app = join(audiveris, 'lib', 'app');
    await rename(join(extracted, 'lib', 'app'), app);
    await omitJaiCoreFromApp(app);
    await rename(join(extracted, 'share'), join(audiveris, 'share'));
    await installJavaRuntime(target, join(omr, 'java'), scratch);
    const tessdata = join(omr, 'tessdata');
    const licenses = join(omr, 'licenses');
    await mkdir(tessdata);
    await mkdir(licenses);
    await fetchPinned(ENGLISH_MODEL, join(tessdata, 'eng.traineddata'));
    await fetchPinned(ENGLISH_MODEL_LICENSE, join(tessdata, 'LICENSE'));
    await fetchPinned(AUDIVERIS_LICENSE, join(licenses, AUDIVERIS_LICENSE.name));
    await writeFile(join(tessdata, 'SOURCE.txt'), ENGLISH_MODEL_NOTICE);
    const upstreamNotice =
      `Audiveris ${AUDIVERIS_VERSION}, AGPL-3.0 (Ubuntu 22.04 x86_64)\n` +
      `Corresponding source: ${AUDIVERIS_SOURCE}\nOfficial package: ${deb.url}\nSHA256 ${deb.sha256}\n` +
      `Unused legacy dependencies omitted: ${audiverisOmissions.join(', ')}\n` +
      'Bundled Temurin Java notices: java/legal/\nUpstream package copyright: audiveris/share/doc/copyright\n';
    await writeFile(join(omr, 'SOURCE.txt'), upstreamNotice);
    const manifest = await engineManifest(omr);
    await writeFile(join(omr, 'engine.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(join(omr, 'stage.json'), `${JSON.stringify(marker, null, 2)}\n`);
    await rm(destination, { recursive: true, force: true });
    await rename(omr, destination);
    console.log(
      `[stage-linux-omr] Audiveris ${AUDIVERIS_VERSION}: ${manifest.classpath.length} JARs, bundled JVM and English OCR staged in ${destination}`,
    );
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[stage-linux-omr] ${error.message}`);
  process.exitCode = 1;
});
