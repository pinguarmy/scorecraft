#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fetchPinned } from '../download.mjs';
import {
  javaDistribution,
  JAVA_BUILD_COMMIT,
  JAVA_SOURCE_ASSET,
  JAVA_SOURCE_COMMIT,
  JAVA_UPSTREAM_DOWNLOAD,
  JAVA_VERSION,
  WINDOWS_JAVA_SOURCE_ASSET,
} from './java-distribution.mjs';

const exec = promisify(execFile);
const ciCommit = '564ca22ec41f71df2cb6dd6774383fec6212abca';
const jdkSource = 'OpenJDK25U-jdk-sources_25.0.3_9.tar.gz';
const parts = [
  [jdkSource, 'd49a4e25d27680bde7ec49e16815b29051f52cf64c913dc3b1e61d20fdd27458'],
  [`${jdkSource}.json`, 'a4e7fa924c067498b628fc6d3a6ac3adbdc44f32bf0af7db9342553fc2713d7d'],
  [
    'OpenJDK25U-jre_aarch64_mac_hotspot_25.0.3_9.tar.gz.json',
    'a6f040512d44c788df8da0e85579915650ff5a2f1dd2790028f2662dd62fe42d',
  ],
  [
    'OpenJDK25U-jre_x64_mac_hotspot_25.0.3_9.tar.gz.json',
    '108a98bcae10c3fc4dfb8234b4d50cb650f202bbfb903a93f6c5c311db0fa3a3',
  ],
  [
    'OpenJDK25U-jre_x64_linux_hotspot_25.0.3_9.tar.gz.json',
    '33818dbcdacecf94e948edd041259ba8daa6826b92690e75348ebdb0fa1dcdb7',
  ],
  [
    'OpenJDK25U-sbom_aarch64_mac_hotspot_25.0.3_9.json',
    'ff31fdf99e1e86d9b44a7cff324b3d3b85e71c9a03cd3c052b91bd49625bdac2',
  ],
  ['OpenJDK25U-sbom_x64_mac_hotspot_25.0.3_9.json', 'fda72383bc29d66558d8795d53ba373f416191b4761c6acaa0f1641d9a606f03'],
  [
    'OpenJDK25U-sbom_x64_linux_hotspot_25.0.3_9.json',
    'abd7ce34bd0fc9c52dc2e51c2144a89971a1007fd0a8c024f38d0627124a7960',
  ],
  [
    `temurin-build-${JAVA_BUILD_COMMIT}.tar.gz`,
    '1c0cdcec98d7f43652ad26b7a54f33172089018ca58759ffc6d6fc0ee18ebd3f',
    `https://codeload.github.com/adoptium/temurin-build/tar.gz/${JAVA_BUILD_COMMIT}`,
  ],
  [
    `ci-jenkins-pipelines-${ciCommit}.tar.gz`,
    '83e64e8d7bc598d2cac57ae3ef0128ac451c705bd0e8ef9e90426f9b8cd29389',
    `https://codeload.github.com/adoptium/ci-jenkins-pipelines/tar.gz/${ciCommit}`,
  ],
  [
    'gcc-14.2.0.tar.xz',
    'a7b39bc69cbf9e25826c5a60ab26477001f7c08d85cec04bc0e29cabed6f3cc9',
    'https://ftp.gnu.org/gnu/gcc/gcc-14.2.0/gcc-14.2.0.tar.xz',
  ],
].map(([name, sha256, url = `${JAVA_UPSTREAM_DOWNLOAD}/${name}`]) => ({ name, sha256, url }));
const binaries = ['darwin-arm64', 'darwin-x64', 'linux-x64'].map(javaDistribution);
const windowsBinary = javaDistribution('win32-x64');
const windowsSource = {
  name: `microsoft-openjdk-jdk25u-${windowsBinary.sourceCommit}.tar.gz`,
  sha256: '41c4b163d90e7bf2d2af1f344d5c193a646dcae22ff138117adf77056ed3ad7b',
  url: `https://codeload.github.com/microsoft/openjdk-jdk25u/tar.gz/${windowsBinary.sourceCommit}`,
};
const windowsLicense = {
  url: 'https://learn.microsoft.com/en-us/java/openjdk/faq#how-are-these-binaries-licensed',
  excerpt: 'General Public License 2.0 with Classpath Exception (GPLv2+CE).',
};

async function verifyMetadata(directory, { name, sha256 }) {
  const metadata = JSON.parse(await readFile(join(directory, `${name}.json`), 'utf8'));
  if (
    metadata.sha256 !== sha256 ||
    metadata.scmRef !== `jdk-${JAVA_VERSION}_adopt` ||
    metadata.openjdk_source !== `https://github.com/adoptium/jdk25u/commit/${JAVA_SOURCE_COMMIT}` ||
    metadata.buildRef !== `https://github.com/adoptium/temurin-build/commit/${JAVA_BUILD_COMMIT}` ||
    JSON.parse(metadata.BUILD_CONFIGURATION_param).CI_REF !== 'v2026.04.01'
  ) {
    throw new Error(`Inconsistent Adoptium source provenance: ${name}`);
  }
}

async function assemble(destination, temporary, archiveName, provenance, validate) {
  const root = archiveName.slice(0, -'.tar.gz'.length);
  const contents = join(temporary, root);
  await mkdir(contents);
  for (const asset of provenance.parts) await fetchPinned(asset, join(contents, asset.name));
  await validate?.(contents);
  await writeFile(join(contents, 'PROVENANCE.json'), `${JSON.stringify(provenance, null, 2)}\n`);
  await writeFile(
    join(contents, 'README.md'),
    await readFile(new URL('../../docs/JAVA_DISTRIBUTION.md', import.meta.url)),
  );
  const archive = join(temporary, archiveName);
  await exec('tar', ['-czf', archive, '-C', temporary, root], { timeout: 120_000, windowsHide: true });
  const output = join(destination, archiveName);
  await link(archive, output); // Do not silently replace an existing release asset.
  console.log(output);
}

async function main() {
  const [directory, ...extra] = process.argv.slice(2);
  if (!directory || extra.length) {
    throw new Error('Usage: node scripts/desktop/java-distribution-source.mjs <release asset directory>');
  }
  const destination = resolve(directory);
  await mkdir(destination, { recursive: true });
  const temporary = await mkdtemp(join(destination, '.java-source-'));
  try {
    await assemble(destination, temporary, JAVA_SOURCE_ASSET, { binaries, parts }, async (contents) => {
      for (const asset of [parts[0], ...binaries]) await verifyMetadata(contents, asset);
    });
    await assemble(
      destination,
      temporary,
      WINDOWS_JAVA_SOURCE_ASSET,
      {
        binaries: [windowsBinary],
        parts: [windowsSource],
        license: windowsLicense,
      },
      async (contents) => {
        // GitHub's archive root embeds the requested full revision; the pinned digest protects the rest.
        const root = `openjdk-jdk25u-${windowsBinary.sourceCommit}`;
        const required = [
          'LICENSE',
          'ASSEMBLY_EXCEPTION',
          'configure',
          'Makefile',
          'make/Images.gmk',
          'doc/building.md',
        ];
        const { stdout } = await exec(
          'tar',
          ['-tf', join(contents, windowsSource.name), ...required.map((file) => `${root}/${file}`)],
          {
            timeout: 60_000,
            windowsHide: true,
          },
        );
        if (stdout.trim().split(/\r?\n/).length !== required.length)
          throw new Error('Incomplete Microsoft OpenJDK sources');
      },
    );
  } finally {
    // The temporary path is the private mkdtemp child created for this invocation.
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[java-distribution-source] ${error.message}`);
  process.exitCode = 1;
});
