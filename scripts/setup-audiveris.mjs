#!/usr/bin/env node
// Installs the pinned Audiveris for macOS arm64 into .tools/audiveris for running ScoreCraft from source.
//   npm run setup:omr [-- --ocr-only]
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fetchPinned } from './download.mjs';
import {
  AUDIVERIS_DOWNLOAD,
  AUDIVERIS_VERSION,
  ENGLISH_MODEL,
  ENGLISH_MODEL_LICENSE,
  ENGLISH_MODEL_NOTICE,
} from './pins.mjs';

const run = promisify(execFile);
const TOOLS_DIR = fileURLToPath(new URL('../.tools/', import.meta.url));
const AUDIVERIS_DIR = join(TOOLS_DIR, 'audiveris');
const DMG_NAME = `Audiveris-${AUDIVERIS_VERSION}-macosx-arm64.dmg`;
const DMG = {
  name: DMG_NAME,
  url: `${AUDIVERIS_DOWNLOAD}/${DMG_NAME}`,
  sha256: '17491af8b6d40153b031dd1f0815e37213f0999ef23f10586af46706e59b2eb6',
};

async function installEnglishModel(directory) {
  const tessdata = join(directory, 'tessdata');
  await mkdir(tessdata, { recursive: true });
  await fetchPinned(ENGLISH_MODEL, join(tessdata, 'eng.traineddata'));
  await fetchPinned(ENGLISH_MODEL_LICENSE, join(tessdata, 'LICENSE'));
  await writeFile(join(tessdata, 'SOURCE.txt'), ENGLISH_MODEL_NOTICE);
  console.log(`[setup-audiveris] English OCR model verified: ${ENGLISH_MODEL.sha256}`);
}

async function writeLauncher(directory) {
  const launcher = join(directory, 'launch');
  await writeFile(launcher, buildLauncherScript(), { mode: 0o755 });
  return launcher;
}

export function buildLauncherScript() {
  return `#!/bin/sh
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$DIR/Audiveris.app"
USER_DATA_DIR="$DIR/data"
USER_CONFIG_DIR="$DIR/config"
USER_CACHE_DIR="$DIR/cache"

mkdir -p "$USER_DATA_DIR" "$USER_CONFIG_DIR" "$USER_CACHE_DIR"
# Audiveris WellKnowns uses the HOME environment, not Java's user.home.
export HOME="$USER_DATA_DIR"
export TESSDATA_PREFIX="$DIR/tessdata"
if [ ! -s "$TESSDATA_PREFIX/eng.traineddata" ]; then
  echo "English OCR data missing. Run npm run setup:omr -- --ocr-only" >&2
  exit 1
fi

JAVA_BIN="$APP/Contents/runtime/Contents/Home/bin/java"
MACOS_BIN="$APP/Contents/MacOS/Audiveris"

if [ -x "$JAVA_BIN" ] && [ -d "$APP/Contents/app" ]; then
  exec "$JAVA_BIN" \\
    -Djpackage.app-version=5.11.0 \\
    --add-exports=java.desktop/sun.awt.image=ALL-UNNAMED \\
    --enable-native-access=ALL-UNNAMED \\
    -Dsun.java2d.uiScale.enabled=true \\
    -Dfile.encoding=UTF-8 \\
    -Djava.awt.headless=true \\
    -Duser.home="$USER_DATA_DIR" \\
    -Daudiveris.data="$USER_DATA_DIR" \\
    -Daudiveris.config="$USER_CONFIG_DIR" \\
    -Daudiveris.cache="$USER_CACHE_DIR" \\
    -Xms256m \\
    -Xmx2g \\
    -cp "$APP/Contents/app/*" \\
    Audiveris \\
    "$@"
else
  echo "[Audiveris Launcher] Error: Bundled JVM or app classpath missing in $APP; rerun npm run setup:omr" >&2
  exit 1
fi
`;
}

async function main() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error(
      'Pinned setup supports macOS arm64 only. Set AUDIVERIS_BIN to your separately installed Audiveris executable.',
    );
  }
  await mkdir(TOOLS_DIR, { recursive: true });
  if (process.argv.includes('--ocr-only')) {
    if (!existsSync(join(AUDIVERIS_DIR, 'Audiveris.app')))
      throw new Error('Install Audiveris first with npm run setup:omr');
    await installEnglishModel(AUDIVERIS_DIR);
    await run(await writeLauncher(AUDIVERIS_DIR), ['-version'], { timeout: 30_000 });
    console.log('[setup-audiveris] English OCR configured without replacing the app or its configuration.');
    return;
  }

  const staging = await mkdtemp(join(TOOLS_DIR, 'staging-'));
  const mountPoint = await mkdtemp(join(TOOLS_DIR, 'mount-'));
  let mounted = false;
  try {
    const dmg = await fetchPinned(DMG, join(staging, DMG_NAME));
    const attach = spawn(
      'hdiutil',
      ['attach', dmg, '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mountPoint],
      {
        stdio: ['pipe', 'ignore', 'inherit'],
      },
    );
    attach.stdin.end('Y\n'); // Accept the embedded license agreement.
    await new Promise((resolve, reject) => {
      attach.once('error', reject);
      attach.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`hdiutil attach failed (${code})`))));
    });
    mounted = true;
    await run('cp', ['-aR', join(mountPoint, 'Audiveris.app'), join(staging, 'Audiveris.app')], { timeout: 60_000 });
    await rm(dmg);
    await installEnglishModel(staging);
    const launcher = await writeLauncher(staging);
    const help = await run(launcher, ['-help'], { timeout: 30_000 });
    if (!help.stdout.includes('audiveris [OPTIONS]'))
      throw new Error(`Launcher probe failed:\n${help.stdout}${help.stderr}`);
    const version = await run(launcher, ['-version'], { timeout: 30_000 });
    if (!version.stdout.includes(AUDIVERIS_VERSION))
      throw new Error(`Unexpected Audiveris version:\n${version.stdout}`);
    // Keep local settings and caches when reinstalling.
    for (const name of ['data', 'config', 'cache']) {
      const kept = join(AUDIVERIS_DIR, name);
      if (existsSync(kept)) await cp(kept, join(staging, name), { recursive: true });
    }
    await rm(AUDIVERIS_DIR, { recursive: true, force: true });
    await rename(staging, AUDIVERIS_DIR);
    console.log(
      `[setup-audiveris] Installed Audiveris ${AUDIVERIS_VERSION}. Launcher: ${join(AUDIVERIS_DIR, 'launch')}`,
    );
  } finally {
    // Never recursively remove a mount point that may still be attached.
    if (mounted) await run('hdiutil', ['detach', mountPoint, '-quiet'], { timeout: 15_000 });
    await rmdir(mountPoint).catch(() => {});
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error('[setup-audiveris]', error.message);
    process.exitCode = 1;
  });
