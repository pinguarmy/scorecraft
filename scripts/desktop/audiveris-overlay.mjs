import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { JAVA_UPSTREAM_DOWNLOAD, JAVA_VERSION, fetchJavaAsset } from './java-distribution.mjs';

const exec = promisify(execFile);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const AUDIVERIS_REVISION = '9e1e55cd2746037d059345881c53e6a6754bffbd';
/** File name of the overlay. Stagers put it beside audiveris.jar and first on the classpath. */
export const OVERLAY_JAR = 'scorecraft-audiveris-compat.jar';
const OMR = 'app/src/main/java/org/audiveris/omr';
/** SHA-256 of each upstream source file as GitHub serves it at AUDIVERIS_REVISION (CRLF line ends). */
const UPSTREAM = Object.freeze({
  [`${OMR}/Main.java`]: '608bc2319a16f3d7e2bb53164e4c6d707622794726d62ab27a70b708a50204db',
  [`${OMR}/WellKnowns.java`]: '9eec44fc769aa9a27cdffde02c9186f655760b902a0007c12eefd3d3d8cef85b',
  [`${OMR}/image/ImageLoading.java`]: 'f05bd3a3df6848334924ef81316f86dc26e09f96d923ee9b07785baa84ac6494',
  [`${OMR}/score/PartwiseBuilder.java`]: '490ce0a76e54be61778f887e6e5d5a00a478ab6e83454cf6cfdfba19ea8f6e61',
  [`${OMR}/score/Score.java`]: 'f06f45c1086e07f4ebe37fc88f1c1dd1e547b14f96bd838798a7e44bfc33cfa5',
  [`${OMR}/sheet/Book.java`]: '2cac9a011635a65aa3f336cd82889cc4271bf8a3b3dbcebedf7ab8228cfd6b71',
  [`${OMR}/sheet/Part.java`]: 'a57e2bb280a6d8e56316e8fe79ee3bf11be69f883f4c8c694d9b2a421cd35aff',
  [`${OMR}/sheet/SheetStub.java`]: 'bddb2007eab849877e82d4a000127e5b5cefe8fb9d82d80de4b8341c271bbe3b',
  [`${OMR}/sheet/PartBarline.java`]: 'c0bbedbef77a97169680eac950b9cc67fecd392d9f73ed65ee6ffeed28b5dd82',
  [`${OMR}/sheet/curve/ArcRetriever.java`]: '8cdcd250868355ed585c36fded39b771a0565dd62a0648cccc36e5da092f8942',
  [`${OMR}/sheet/curve/SegmentsBuilder.java`]: 'bd5aeb817a6e0c4a0efa5deeb231646469e060b7b52e30d46a1ea3274923ac32',
  [`${OMR}/sheet/curve/SlurLinker.java`]: 'd9f92f97b42aad8c3763bdae7db35b272b394b2154014c03b665baaf12fbe797',
  [`${OMR}/sheet/curve/SlursBuilder.java`]: '651e4576dceae7cb2a4b8a97b632e2a17eba37e409ab625225894893b4d334b3',
  [`${OMR}/sheet/grid/BarsRetriever.java`]: '6d040d5c7a1c963ffbcc33cafb4025fb00f4234d71fb3e81da608897e0b9781b',
  [`${OMR}/sheet/rhythm/Measure.java`]: 'c1299a305ff168ffe57b5a537da384ca63d69beda5ecc57bd2f64ce0f372e611',
  [`${OMR}/sheet/rhythm/MeasureStack.java`]: '9d0f711b03636cbc3b307e3a593ed9674e3e6536aebf5a9d0745529e5e1a5ad3',
  [`${OMR}/sheet/rhythm/Slot.java`]: '068e83b8b95bfa67402daa9d4a9d5d09104ba0fecd81ac005a127f51939b5ef8',
  [`${OMR}/sheet/rhythm/Voices.java`]: '6083ba31142072253331ce533af285986211309ed7c4240fcb0b1137dccb0c68',
  [`${OMR}/sig/inter/AbstractNoteInter.java`]: 'a2ceb3c00fc849c7852250c7a89b38c51f4a2c823996461bc30c5d7ba5f3998a',
  [`${OMR}/sig/inter/AbstractPauseInter.java`]: '0d8ddda4be39abeb4809cf915c2d695e84b816761aa9007980472911a24a228d',
});
const PATCHES = Object.freeze({
  // Keeps a page going when one part, barline, staff or chord is missing in a messy scan.
  guards: 'desktop/patches/audiveris-5.11.0-scorecraft-guards.patch',
  // Keeps Audiveris loaded between scans (ScoreCraftService) instead of starting Java each time.
  service: 'desktop/patches/audiveris-5.11.0-scorecraft-service.patch',
  // Renders a scan finer than 300 DPI at a multiple of it and averages down, keeping thin lines.
  pdfRendering: 'desktop/patches/audiveris-5.11.0-scorecraft-pdf-rendering.patch',
  // Uses ScoreCraft's own folders when Windows Explorer cannot report a Documents folder.
  windowsProfile: 'desktop/patches/audiveris-5.11.0-windows-profile.patch',
});
/** Temurin JDKs used only to compile the overlay on the build machine. They are not shipped. */
const BUILD_JDKS = new Map([
  ['darwin-arm64', ['aarch64_mac', '7baab4d69a15554e119b86ff78d40e3fdc28819b5b322955c913cebfe3f6a37c']],
  ['darwin-x64', ['x64_mac', '4c539a18b4d656960ff6766727e9ca546fc17f7a29714dba9e7b47bdcb37c447']],
  ['linux-x64', ['x64_linux', '69264a7a211bf5029830d07bc3370f879769d62ebc5b5488e90c9343a2da0e1f']],
  ['linux-arm64', ['aarch64_linux', '3e4287cb98870ba824ed698854bdc27cff984254caf66dd12cc291e7bfdde26b']],
]);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * What goes into the overlay for one platform: the upstream files it starts from and the patches,
 * with their hashes. Stage receipts record it, so a stage built from older patches is not reused.
 */
export function audiverisOverlay(platform) {
  const shared = [PATCHES.guards, PATCHES.pdfRendering, PATCHES.service];
  const patches = platform === 'win32' ? [PATCHES.windowsProfile, ...shared] : shared;
  return {
    upstreamCommit: AUDIVERIS_REVISION,
    patches: patches.map((file) => ({ file, sha256: hash(readFileSync(path.join(ROOT, file))) })),
    // WellKnowns is changed only by the Windows patch.
    sources: Object.fromEntries(
      Object.entries(UPSTREAM).filter(([file]) => platform === 'win32' || !file.endsWith('/WellKnowns.java')),
    ),
  };
}

/**
 * Download the pinned Temurin JDK for this build machine into scratch and return its bin folder.
 * Mac and Linux stage a JRE, which has no compiler.
 */
export async function installBuildJdk(scratch) {
  const host = `${process.platform}-${process.arch}`;
  const asset = BUILD_JDKS.get(host);
  if (!asset) throw new Error(`No pinned build JDK for ${host}`);
  const [suffix, sha256] = asset;
  const name = `OpenJDK25U-jdk_${suffix}_hotspot_25.0.3_9.tar.gz`;
  const work = await mkdtemp(path.join(scratch, 'build-jdk-'));
  const archive = path.join(work, name);
  await fetchJavaAsset({ name, sha256, url: `${JAVA_UPSTREAM_DOWNLOAD}/${name}` }, archive);
  await exec('tar', ['-xzf', archive, '-C', work], { timeout: 120_000 });
  const home = path.join(work, `jdk-${JAVA_VERSION}`);
  return path.join(process.platform === 'darwin' ? path.join(home, 'Contents', 'Home') : home, 'bin');
}

/**
 * Build the overlay JAR from the pinned upstream sources and ScoreCraft's patches, and write it to
 * `jar` (relative to omrRoot). The original Audiveris JARs are left untouched; the overlay only
 * holds the patched classes and goes first on the classpath.
 */
export async function buildAudiverisOverlay({ omrRoot, jar, classpath, platform, jdkBin }) {
  const root = await realpath(omrRoot);
  const scratch = await realpath(await mkdtemp(path.join(root, '.audiveris-patch-')));
  const overlay = audiverisOverlay(platform);
  try {
    const sources = [];
    for (const [source, sha256] of Object.entries(overlay.sources)) {
      const url = `https://raw.githubusercontent.com/Audiveris/audiveris/${AUDIVERIS_REVISION}/${source}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`Could not fetch Audiveris patch base (HTTP ${response.status}): ${source}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (hash(bytes) !== sha256) throw new Error(`Audiveris patch base checksum mismatch: ${source}`);
      const file = path.join(scratch, source);
      await mkdir(path.dirname(file), { recursive: true });
      // Patches use LF. Ignore user Git settings (especially autocrlf) so every host gets the same source.
      await writeFile(file, bytes.toString('utf8').replaceAll('\r\n', '\n'), { flag: 'wx' });
      sources.push(file);
    }
    const run = { cwd: scratch, windowsHide: true, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 };
    for (const patch of overlay.patches) {
      // git apply refuses a patch that does not match its base exactly; the base is pinned above.
      await exec('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', path.join(ROOT, patch.file)], {
        ...run,
        env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(scratch) },
      });
      // Classes a patch adds, such as ScoreCraftService, are compiled too.
      const added = (await readFile(path.join(ROOT, patch.file), 'utf8')).matchAll(
        /^--- \/dev\/null\n\+\+\+ b\/(.+)$/gm,
      );
      for (const [, file] of added) sources.push(path.join(scratch, file));
    }
    const classes = path.join(scratch, 'classes');
    await mkdir(classes);
    const tool = (name) => path.join(jdkBin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
    await exec(
      tool('javac'),
      [
        '-encoding',
        'UTF-8',
        '--release',
        '25',
        '-proc:none',
        '-nowarn',
        '-classpath',
        classpath.map((item) => path.join(root, item)).join(path.delimiter),
        '-d',
        classes,
        ...sources,
      ],
      run,
    );
    const packed = path.join(scratch, 'overlay.jar');
    await exec(
      tool('jar'),
      ['--create', '--file', packed, '--no-manifest', '--date=2026-04-01T00:00:00Z', '-C', classes, '.'],
      run,
    );
    await writeFile(path.join(root, jar), await readFile(packed), { flag: 'wx' });
    return jar;
  } finally {
    // Only remove the absolute, canonical scratch directory created above.
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
