import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const cacheDir = fileURLToPath(new URL('../../.tools/downloads/', import.meta.url));
export const JAVA_VERSION = '25.0.3+9';
export const JAVA_SOURCE_COMMIT = 'cda0a1776184913ea2359ccb7c074004cc72190e';
export const JAVA_BUILD_COMMIT = 'a612825ee82a20ac872d60958c349854c1f29a8e';
export const JAVA_UPSTREAM_DOWNLOAD = `https://github.com/adoptium/temurin25-binaries/releases/download/jdk-${encodeURIComponent(JAVA_VERSION)}`;
export const JAVA_SOURCE_RELEASE = 'https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0';
export const JAVA_SOURCE_ASSET = `ScoreCraft-Temurin-${JAVA_VERSION}-corresponding-source.tar.gz`;
export const WINDOWS_JAVA_SOURCE_ASSET = `ScoreCraft-Microsoft-OpenJDK-${JAVA_VERSION}-corresponding-source.tar.gz`;
const windowsJava = {
  vendor: 'Microsoft',
  version: JAVA_VERSION,
  name: 'microsoft-jdk-25.0.3-windows-x64.zip',
  sha256: 'ba3ce9fa6ebb921eccda29b08c2bad26b5f8839080931096c73f306e0dd9856f',
  url: 'https://aka.ms/download-jdk/microsoft-jdk-25.0.3-windows-x64.zip',
  sourceRelease: JAVA_SOURCE_RELEASE,
  sourceAsset: WINDOWS_JAVA_SOURCE_ASSET,
  sourceCommit: '7a05ec815bae26c959a47577a4490630822712a1',
};

function javaSourceNotice(asset) {
  const product = asset.vendor === 'Microsoft' ? 'Microsoft Build of OpenJDK' : 'Eclipse Temurin';
  return (
    `${product} ${JAVA_VERSION} (OpenJDK)\n\n` +
    'See legal/java.base/LICENSE and ASSEMBLY_EXCEPTION for license terms, exceptions and warranty disclaimer.\n' +
    `Get the corresponding source code and build scripts from the ScoreCraft release:\n${JAVA_SOURCE_RELEASE}\n` +
    `Download: ${asset.sourceAsset}\n`
  );
}
const targets = new Map([
  [
    'darwin-arm64',
    ['aarch64_mac', 'tar.gz', 'Darwin', 'aarch64', '287cc80077dc2ffd0e5733ba238f92206a84c26bef33e6881a23c213e4c35af4'],
  ],
  [
    'darwin-x64',
    ['x64_mac', 'tar.gz', 'Darwin', 'x86_64', '594bf4e7d15b622157a54915de7e458c208e3363d61a5e488d8abfbda9aff3e5'],
  ],
  [
    'linux-x64',
    ['x64_linux', 'tar.gz', 'Linux', 'x86_64', '487ad434d8b121ae3902d5ad9cb830cd8e1f75fefad6e2ba80f89d60e3db95d7'],
  ],
]);

export function javaDistribution(target) {
  if (target === 'win32-x64') return { ...windowsJava };
  const asset = targets.get(target);
  if (!asset) throw new Error(`Unsupported Java runtime target: ${target}`);
  const [suffix, extension, , , sha256] = asset;
  const name = `OpenJDK25U-jre_${suffix}_hotspot_25.0.3_9.${extension}`;
  return {
    vendor: 'Eclipse Adoptium',
    version: JAVA_VERSION,
    name,
    sha256,
    url: `${JAVA_UPSTREAM_DOWNLOAD}/${name}`,
    sourceRelease: JAVA_SOURCE_RELEASE,
    sourceAsset: JAVA_SOURCE_ASSET,
    sourceCommit: JAVA_SOURCE_COMMIT,
    buildCommit: JAVA_BUILD_COMMIT,
  };
}

async function fileIfPresent(path) {
  return lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
}

async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

// Copy to a private destination before verification, even for cached archives.
export async function fetchJavaAsset(asset, destination) {
  const external = process.env.SCORECRAFT_OMR_CACHE;
  for (const directory of new Set([external, cacheDir].filter(Boolean))) {
    const path = join(directory, asset.name);
    const entry = await fileIfPresent(path);
    if (!entry) continue;
    if (!entry.isFile()) throw new Error(`Java asset cache is not a regular file: ${path}`);
    await copyFile(path, destination, constants.COPYFILE_EXCL);
    if ((await sha256File(destination)) !== asset.sha256) throw new Error(`Java asset cache SHA-256 mismatch: ${path}`);
    return;
  }
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok || !response.body) throw new Error(`Java asset download failed (${response.status}): ${asset.url}`);
  await pipeline(response.body, createWriteStream(destination, { flags: 'wx' }));
  if ((await sha256File(destination)) !== asset.sha256) throw new Error(`Java asset SHA-256 mismatch: ${asset.url}`);
  await mkdir(cacheDir, { recursive: true });
  await copyFile(destination, join(cacheDir, asset.name), constants.COPYFILE_EXCL).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
}

export async function verifyJavaRuntime(target, javaHome, { requireSourceNotice = true } = {}) {
  const asset = javaDistribution(target);
  const windows = target === 'win32-x64';
  const [, , os, arch] = windows ? [null, null, 'Windows', 'x86_64'] : targets.get(target);
  const release = new Set((await readFile(join(javaHome, 'release'), 'utf8')).split(/\r?\n/));
  for (const field of [
    `IMPLEMENTOR="${asset.vendor}"`,
    `IMPLEMENTOR_VERSION="${windows ? 'Microsoft-13877124' : `Temurin-${JAVA_VERSION}`}"`,
    `JAVA_RUNTIME_VERSION="${JAVA_VERSION}-LTS"`,
    `SOURCE=".:git:${asset.sourceCommit.slice(0, 12)}"`,
    ...(asset.buildCommit ? [`BUILD_SOURCE="git:${asset.buildCommit}"`] : []),
    `OS_NAME="${os}"`,
    `OS_ARCH="${arch}"`,
  ]) {
    if (!release.has(field)) throw new Error(`Unexpected Java release metadata for ${target}: missing ${field}`);
  }
  if (
    requireSourceNotice &&
    (await readFile(join(javaHome, 'SCORECRAFT-SOURCE.txt'), 'utf8')) !== javaSourceNotice(asset)
  ) {
    throw new Error(`Missing or invalid Java source notice for ${target}`);
  }
  const java = target === 'win32-x64' ? 'java.exe' : 'java';
  const vm = { Windows: 'bin/server/jvm.dll', Darwin: 'lib/server/libjvm.dylib', Linux: 'lib/server/libjvm.so' }[os];
  for (const file of [
    `bin/${java}`,
    vm,
    'lib/modules',
    'legal/java.base/LICENSE',
    'legal/java.base/ASSEMBLY_EXCEPTION',
    ...(windows ? ['bin/msvcp140.dll', 'bin/vcruntime140.dll', 'bin/vcruntime140_1.dll', 'bin/ucrtbase.dll'] : []),
  ]) {
    const entry = await stat(join(javaHome, file));
    if (!entry.isFile() || !entry.size || (file === 'bin/java' && !(entry.mode & 0o111))) {
      throw new Error(`Incomplete Java runtime for ${target}: ${file}`);
    }
  }
}

export async function installJavaRuntime(target, destination, scratch) {
  const asset = javaDistribution(target);
  if (!isAbsolute(destination) || !isAbsolute(scratch) || (await fileIfPresent(destination))) {
    throw new Error('Java installation requires absolute paths and a new Java Home destination');
  }
  const work = await mkdtemp(join(scratch, 'java-'));
  try {
    const archive = join(work, asset.name);
    await fetchJavaAsset(asset, archive);
    const extracted = join(work, 'extracted');
    await mkdir(extracted);
    // Windows' built-in tar is libarchive and reads ZIP; POSIX tar is not always libarchive.
    const unzip = asset.name.endsWith('.zip') && process.platform !== 'win32';
    await exec(unzip ? 'unzip' : 'tar', unzip ? ['-q', archive, '-d', extracted] : ['-xf', archive, '-C', extracted], {
      timeout: 120_000,
      windowsHide: true,
    });
    const root = join(extracted, `jdk-${JAVA_VERSION}${target === 'win32-x64' ? '' : '-jre'}`);
    const javaHome = target.startsWith('darwin-') ? join(root, 'Contents', 'Home') : root;
    await writeFile(join(javaHome, 'SCORECRAFT-SOURCE.txt'), javaSourceNotice(asset), { flag: 'wx' });
    await verifyJavaRuntime(target, javaHome);
    await rename(javaHome, destination);
    console.log(`Staged ${asset.vendor} ${asset.version} (${target}, SHA-256 ${asset.sha256})`);
  } finally {
    // work is the private mkdtemp child allocated above, not the caller's stage.
    await rm(work, { recursive: true, force: true });
  }
}
