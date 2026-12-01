import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import builder from 'electron-builder';
import { build } from 'esbuild';
import { ENGLISH_MODEL_SHA256 } from '../setup-audiveris.mjs';
import { desktopConfig } from './electron-builder.config.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const stageRoot = path.join(root, '.desktop-stage');
const desktopBuild = path.join(root, 'desktop-build');
const { name, version, description, license, devDependencies } = JSON.parse(
  await readFile(path.join(root, 'package.json'), 'utf8'),
);
const electronVersion = devDependencies.electron;

const { Arch, Platform } = builder;
const targets = {
  mac: { platform: Platform.MAC, arches: ['arm64', 'x64'], stager: 'mac', formats: ['dmg'] },
  win: { platform: Platform.WINDOWS, arches: ['x64'], stager: 'win', formats: ['zip'] },
  'win-installer': { platform: Platform.WINDOWS, arches: ['x64'], stager: 'win', formats: ['zip', 'nsis'] },
  linux: {
    platform: Platform.LINUX,
    arches: ['x64'],
    stager: 'linux',
    formats: process.platform === 'linux' ? ['deb', 'tar.gz'] : ['tar.gz'],
  },
};

function runNode(file, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { cwd: root, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${file} failed (${signal || `exit ${code}`})`));
    });
  });
}

async function buildMain(outDir) {
  await mkdir(outDir, { recursive: true });
  const outfile = path.join(outDir, 'main.mjs');
  await build({
    absWorkingDir: root,
    entryPoints: ['desktop/main.mjs'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['electron'],
    banner: {
      js: "import { createRequire as __scorecraftCreateRequire } from 'node:module'; const require = __scorecraftCreateRequire(import.meta.url);",
    },
  });
  // esbuild does not parse the banner together with its output. Check their combined syntax.
  await runNode('--check', [outfile]);
  // Server dependencies are bundled by esbuild. Electron-builder needs no production node_modules.
  const metadata = {
    name,
    version,
    description,
    license,
    type: 'module',
    main: 'main.mjs',
    homepage: 'https://github.com/pinguarmy/scorecraft',
  };
  await writeFile(path.join(outDir, 'package.json'), `${JSON.stringify(metadata, null, 2)}\n`);
}

async function sha256(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function checkEngine(stage, platform, arch, stageCommand) {
  const omr = path.join(stage, 'omr');
  try {
    const { readBundledEngine } = await import('../../desktop/engine-launch.mjs');
    const { bin, tessdata } = readBundledEngine(omr, platform);
    const jvm = { darwin: 'lib/server/libjvm.dylib', win32: 'bin/server/jvm.dll', linux: 'lib/server/libjvm.so' };
    const jvmPath = path.join(path.dirname(path.dirname(bin)), jvm[platform]);
    const runtime = await stat(jvmPath);
    if (!runtime.isFile() || !runtime.size) throw new Error(`Invalid JVM library: ${jvmPath}`);
    if ((await sha256(path.join(tessdata, 'eng.traineddata'))) !== ENGLISH_MODEL_SHA256) {
      throw new Error('English OCR data has the wrong checksum');
    }
    const marker = JSON.parse(await readFile(path.join(omr, 'stage.json'), 'utf8'));
    const statedTarget = platform === 'win32' ? marker.target : `${marker.platform}-${marker.arch}`;
    if (statedTarget !== `${platform}-${arch}`) throw new Error(`Unexpected engine target: ${statedTarget}`);
  } catch (error) {
    throw new Error(`Cannot package without a complete engine at ${omr}. Run ${stageCommand}.\n${error.message}`, {
      cause: error,
    });
  }
}

async function packageDesktop(target, platform, arch, stage) {
  const stageCommand = `npm run desktop:stage:${target.stager}${arch === target.arches[0] ? '' : ` -- ${arch}`}`;
  await checkEngine(stage, platform, arch, stageCommand);
  const icon = path.join(root, 'desktop', 'assets', 'icon.png');
  if (!(await stat(icon)).isFile()) throw new Error(`Missing desktop icon: ${icon}`);
  // Match the running build with its source, never collect generated package trees into the ZIP.
  await runNode('scripts/check-source-manifest.mjs');
  const scratch = await mkdtemp(path.join(stageRoot, '.package-'));
  try {
    const appDir = path.join(scratch, 'app');
    await buildMain(appDir);
    await runNode('node_modules/typescript/bin/tsc', ['--noEmit']);
    await runNode('node_modules/vite/bin/vite.js', ['build', '--outDir', path.join(scratch, 'dist')]);
    await runNode('scripts/package-source.mjs', [path.join(scratch, 'source.zip')]);
    const artifacts = await builder.build({
      // The bundled app has no runtime npm dependencies. Do not let electron-builder
      // fall back to the repository's development node_modules collector.
      projectDir: appDir,
      config: desktopConfig({ root, appDir, stage, scratch, electronVersion }),
      targets: target.platform.createTarget(target.formats, Arch[arch]),
      publish: 'never',
    });
    for (const artifact of artifacts) console.log(`Desktop artifact: ${path.relative(root, artifact)}`);
  } finally {
    // scratch is a unique directory created by mkdtemp under the project stage root.
    await rm(scratch, { recursive: true, force: true });
  }
}

async function main() {
  const [action, targetName, archArg, ...extra] = process.argv.slice(2);
  if (action === 'build' && !targetName) return buildMain(desktopBuild);
  const target = Object.hasOwn(targets, targetName) ? targets[targetName] : undefined;
  if (
    !target ||
    extra.length ||
    !['stage', 'package'].includes(action) ||
    (action === 'stage' && targetName === 'win-installer')
  ) {
    throw new Error('Usage: package.mjs build | (stage|package) (mac|win|win-installer|linux) [architecture]');
  }
  const arch = archArg?.replace(/^--arch=/, '') || target.arches[0];
  if (!target.arches.includes(arch)) throw new Error(`Unsupported ${targetName} architecture: ${arch}`);
  const platform = target.platform.nodeName;
  if (platform === 'darwin' && process.platform !== 'darwin')
    throw new Error('The macOS DMG requires a macOS build host');
  const stage = path.join(stageRoot, `${platform}-${arch}`);
  await mkdir(stageRoot, { recursive: true });
  // Both staging and packaging use this lock: do not replace an engine while it is being copied.
  // electron-builder also writes shared output metadata in desktop-release/.
  const lock = path.join(stageRoot, '.package-lock');
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`Another desktop command holds ${lock}. Remove it only if the previous process has stopped.`, {
      cause: error,
    });
  }
  try {
    if (action === 'stage') {
      await runNode(`scripts/desktop/stage-${target.stager}-omr.mjs`, [path.join(stage, 'omr'), arch]);
    } else {
      await packageDesktop(target, platform, arch, stage);
    }
  } finally {
    await rmdir(lock);
  }
}

main().catch((error) => {
  console.error(`[desktop] ${error.message}`);
  process.exitCode = 1;
});
