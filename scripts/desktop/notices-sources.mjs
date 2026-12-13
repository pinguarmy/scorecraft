#!/usr/bin/env node
// Builds the non-JVM corresponding-source asset for a desktop release.
//   node scripts/desktop/notices-sources.mjs --output <zip path> --scorecraft-source <ScoreCraft source.zip>
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { zipSync } from 'fflate';

const root = fileURLToPath(new URL('../../', import.meta.url));
const SCORECRAFT_URL = 'https://github.com/pinguarmy/scorecraft';
// ZIP stores local date/time fields. Constructing this as local time keeps the bytes stable across host time zones.
const FIXED_MTIME = new Date(2000, 0, 1, 0, 0, 0);

const repositories = [
  {
    name: 'audiveris',
    revision: '9e1e55cd2746037d059345881c53e6a6754bffbd',
    url: 'https://github.com/Audiveris/audiveris/archive/9e1e55cd2746037d059345881c53e6a6754bffbd.tar.gz',
    licenses: ['AGPL-3.0'],
  },
  {
    name: 'itextpdf',
    revision: 'f9350ff7194da228a650be9b649389103a769ec9',
    url: 'https://github.com/itext/itextpdf/archive/f9350ff7194da228a650be9b649389103a769ec9.tar.gz',
    licenses: ['AGPL-3.0'],
  },
  {
    name: 'logback',
    revision: '407f935603f3f4d7825e4f57f85ed494da3b7197',
    url: 'https://github.com/qos-ch/logback/archive/407f935603f3f4d7825e4f57f85ed494da3b7197.tar.gz',
    licenses: ['EPL-1.0', 'LGPL-2.1'],
  },
  {
    name: 'jfreechart',
    revision: '703427c2acf05f59a3660e03d1207b7ddc057412',
    url: 'https://github.com/jfree/jfreechart/archive/703427c2acf05f59a3660e03d1207b7ddc057412.tar.gz',
    licenses: ['LGPL-2.1'],
  },
  {
    name: 'jgrapht',
    revision: 'fe2d4cdfa42073eb1141e789844adc9c1fc8bf36',
    url: 'https://github.com/jgrapht/jgrapht/archive/fe2d4cdfa42073eb1141e789844adc9c1fc8bf36.tar.gz',
    licenses: ['EPL-2.0', 'LGPL-2.1'],
  },
  {
    name: 'proxymusic',
    revision: '26030ce2fe88f8e38673a1804ecfcc1947be461b',
    url: 'https://github.com/Audiveris/proxymusic/archive/26030ce2fe88f8e38673a1804ecfcc1947be461b.tar.gz',
    licenses: ['LGPL-3.0'],
  },
  {
    name: 'activation',
    revision: '8f8ec08d736983c839d31a7bd98d29594e508785',
    url: 'https://github.com/javaee/activation/archive/8f8ec08d736983c839d31a7bd98d29594e508785.tar.gz',
    licenses: ['CDDL-1.1+GPL-2.0-CE'],
  },
  {
    name: 'jaxb-v2',
    revision: 'ad5fa4c697632694cbcfa80177707db908cd98b2',
    url: 'https://github.com/javaee/jaxb-v2/archive/ad5fa4c697632694cbcfa80177707db908cd98b2.tar.gz',
    licenses: ['CDDL-1.1+GPL-2.0-CE'],
  },
];

const coordinates = [
  ['com.itextpdf', 'itextpdf', '5.5.13.2', ['AGPL-3.0']],
  ['org.jdesktop.bsaf', 'bsaf', '1.9.2', ['LGPL-2.1']],
  ['ch.qos.logback', 'logback-classic', '1.4.14', ['EPL-1.0', 'LGPL-2.1']],
  ['ch.qos.logback', 'logback-core', '1.4.14', ['EPL-1.0', 'LGPL-2.1']],
  ['org.jfree', 'jfreechart', '1.5.6', ['LGPL-2.1']],
  ['org.jgrapht', 'jgrapht-core', '1.5.2', ['EPL-2.0', 'LGPL-2.1']],
  ['org.audiveris', 'proxymusic', '4.0.3', ['LGPL-3.0']],
  ['javax.activation', 'javax.activation-api', '1.2.0', ['CDDL-1.1+GPL-2.0-CE']],
  ['com.sun.activation', 'javax.activation', '1.2.0', ['CDDL-1.1+GPL-2.0-CE']],
  ['javax.xml.bind', 'jaxb-api', '2.3.1', ['CDDL-1.1+GPL-2.0-CE']],
  ['com.sun.xml.bind', 'jaxb-core', '2.3.0.1', ['CDDL-1.1+GPL-2.0-CE']],
  ['com.sun.xml.bind', 'jaxb-impl', '2.3.1', ['CDDL-1.1+GPL-2.0-CE']],
].map(([group, artifact, version, licenses]) => ({ group, artifact, version, licenses }));

// The reviewed copies in this repository of each license's official text.
const licenseTexts = [
  ['AGPL-3.0', 'AGPL-3.0.txt', 'https://www.gnu.org/licenses/agpl-3.0.txt', 'LICENSE'],
  ['GPL-3.0', 'GPL-3.0.txt', 'https://www.gnu.org/licenses/gpl-3.0.txt'],
  ['LGPL-2.1', 'LGPL-2.1.txt', 'https://www.gnu.org/licenses/old-licenses/lgpl-2.1.txt'],
  ['LGPL-3.0', 'LGPL-3.0.txt', 'https://www.gnu.org/licenses/lgpl-3.0.txt'],
  ['EPL-1.0', 'EPL-1.0.html', 'https://www.eclipse.org/legal/epl-v10.html'],
  ['EPL-2.0', 'EPL-2.0.html', 'https://www.eclipse.org/legal/epl-v20.html'],
  [
    'CDDL-1.1+GPL-2.0-CE',
    'CDDL+GPL-1.1.txt',
    'https://oss.oracle.com/licenses/CDDL+GPL-1.1',
    'desktop/notices/CDDL-1.1-or-GPL-2.0-CE.txt',
  ],
].map(([id, name, url, file = `desktop/notices/${name}`]) => ({ id, name, url, file }));

const readme = `# ScoreCraft non-JVM corresponding-source candidate

This archive contains the explicitly listed source artifacts for ScoreCraft, Audiveris 5.11.0, and the copyleft Java dependencies used by the desktop OMR payload. It is a source asset candidate, not a legal-compliance determination.

Scope: this covers ScoreCraft + Audiveris + copyleft Java dependencies only. JVM source is a separate release asset. Electron and permissively licensed npm sources are not required to be bundled in this asset.

## Contents

- \`scorecraft/ScoreCraft-source.zip\` is the caller-supplied ScoreCraft source archive.
- \`upstream/\` contains source archives for the exact Audiveris and dependency revisions listed in \`MANIFEST.json\`.
- \`maven/\` contains the exact Maven Central \`-sources.jar\` and \`.pom\` pair for every listed GAV.
- \`licenses/\` contains the official AGPL 3, GPL 3, LGPL 2.1, LGPL 3, EPL 1, EPL 2, and CDDL + GPL 2 Classpath Exception texts.
- \`MANIFEST.json\` maps every other archive member to its upstream URL, byte size, SHA-256, and selected license identifiers. A manifest cannot contain its own cryptographic hash; verify that file with the independently reported archive-level checks.

For dual-licensed upstream projects, the manifest retains the listed alternatives rather than asserting a legal election. GPL 3 is included with the GNU license set even when no member selects it directly.

## Audiveris repackaging recipe

Use the actual staging implementation inside \`scorecraft/ScoreCraft-source.zip\`; do not substitute a generic dependency prune.

1. Unpack the ScoreCraft source and follow \`scripts/desktop/stage-mac-omr.mjs\`, \`stage-win-omr.mjs\`, or \`stage-linux-omr.mjs\` for the target. Those scripts verify the pinned Audiveris installer and extract it in a private scratch directory.
2. Each staging script calls \`omitJaiCoreFromApp\` from \`scripts/desktop/jai-omission.mjs\`. That script checks the audited Audiveris JAR, verifies the expected legacy JAI SHA-256, removes exactly the single \`jai-core-1.1.3.jar\` classpath line from \`Audiveris.cfg\`, and deletes exactly \`jai-core-1.1.3.jar\`.
3. Preserve both \`jai-imageio-core-1.4.0.jar\` and \`jai-imageio-jpeg2000-1.4.0.jar\` unchanged. Do not modify any other JAR. The omission changes only the launcher configuration and removes the unused nonfree legacy JAI JAR.
4. On Windows, the stager uses \`scripts/desktop/patch-win-audiveris.mjs\` and \`desktop/patches/audiveris-5.11.0-windows-profile.patch\` to build a separate AGPL compatibility JAR from the pinned upstream source. It lets Audiveris use ScoreCraft's writable folders when Explorer's Documents folder is unavailable. Keep it first on the Windows classpath, before the original Audiveris JAR.
5. Keep the staged integrity checks and smoke tests. They confirm that legacy JAI is absent and both ImageIO JARs remain.

No JAI source or binary is included in this source asset.

## Rebuild

From a ScoreCraft builder checkout with Node and \`fflate\` installed:

\`\`\`sh
node scripts/desktop/notices-sources.mjs \\
  --output scorecraft-non-jvm-corresponding-source.zip \\
  --scorecraft-source scorecraft-source.zip
\`\`\`

Both options are required. Members are sorted by path and use a fixed ZIP mtime.
`;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function download(url) {
  console.log(`[notices-sources] Fetching ${url}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}): ${url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`Empty download: ${url}`);
  return bytes;
}

function mavenUrl({ group, artifact, version }, suffix) {
  const filename = `${artifact}-${version}${suffix}`;
  return `https://repo.maven.apache.org/maven2/${group.replaceAll('.', '/')}/${artifact}/${version}/${filename}`;
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: 'string' }, 'scorecraft-source': { type: 'string' } } });
  if (!values.output || !values['scorecraft-source']) {
    throw new Error('Usage: notices-sources.mjs --output <zip path> --scorecraft-source <ScoreCraft source.zip>');
  }
  const output = resolve(values.output);
  const scorecraftBytes = new Uint8Array(await readFile(resolve(values['scorecraft-source'])));

  const records = [];
  const paths = new Set();
  function addRecord(path, bytes, upstreamUrl, selectedLicenses) {
    if (paths.has(path)) throw new Error(`Duplicate output member: ${path}`);
    paths.add(path);
    const contents = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    records.push({
      path,
      contents,
      upstreamUrl,
      byteSize: contents.length,
      sha256: sha256(contents),
      selectedLicenses,
    });
  }

  addRecord('scorecraft/ScoreCraft-source.zip', scorecraftBytes, SCORECRAFT_URL, ['AGPL-3.0']);

  for (const repository of repositories) {
    const bytes = await download(repository.url);
    addRecord(`upstream/${repository.name}-${repository.revision}.tar.gz`, bytes, repository.url, repository.licenses);
  }

  for (const coordinate of coordinates) {
    const { group, artifact, version, licenses } = coordinate;
    const base = `maven/${group.replaceAll('.', '/')}/${artifact}/${version}/${artifact}-${version}`;
    const sourceUrl = mavenUrl(coordinate, '-sources.jar');
    const pomUrl = mavenUrl(coordinate, '.pom');
    addRecord(`${base}-sources.jar`, await download(sourceUrl), sourceUrl, licenses);
    addRecord(`${base}.pom`, await download(pomUrl), pomUrl, licenses);
  }

  for (const license of licenseTexts) {
    addRecord(`licenses/${license.name}`, await readFile(resolve(root, license.file)), license.url, [license.id]);
  }

  addRecord('README.md', Buffer.from(readme, 'utf8'), SCORECRAFT_URL, []);
  records.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const manifest = {
    schemaVersion: 1,
    assetType: 'ScoreCraft non-JVM corresponding-source candidate',
    scope: {
      includes: 'ScoreCraft + Audiveris + copyleft Java dependencies only',
      jvmSource: 'Separate release asset',
      electronAndPermissiveNpmSources: 'Not required to be bundled in this asset',
      jai: 'No JAI source or binary included',
      legalStatus: 'Source asset candidate; not a legal-compliance determination',
    },
    deterministic: { memberOrder: 'Ascending code-unit path order', zipMtime: '2000-01-01 00:00:00 local ZIP fields' },
    memberCoverage:
      'members maps every archive member except MANIFEST.json itself. A cryptographic self-hash is impossible; verify MANIFEST.json with the independent archive check.',
    audiverisRepackaging: {
      scorecraftArchive: 'scorecraft/ScoreCraft-source.zip',
      scripts: [
        'scorecraft/scripts/desktop/jai-omission.mjs inside ScoreCraft-source.zip',
        'scorecraft/scripts/desktop/stage-mac-omr.mjs inside ScoreCraft-source.zip',
        'scorecraft/scripts/desktop/stage-win-omr.mjs inside ScoreCraft-source.zip',
        'scorecraft/scripts/desktop/stage-linux-omr.mjs inside ScoreCraft-source.zip',
      ],
      omittedExactly: ['jai-core-1.1.3.jar'],
      preservedUnchanged: ['jai-imageio-core-1.4.0.jar', 'jai-imageio-jpeg2000-1.4.0.jar'],
      originalJarsModified: false,
      windowsAdditionalJar: {
        file: 'scorecraft-audiveris-compat.jar',
        class: 'org.audiveris.omr.WellKnowns',
        license: 'AGPL-3.0-or-later',
        patch: 'desktop/patches/audiveris-5.11.0-windows-profile.patch',
        build: 'scripts/desktop/patch-win-audiveris.mjs',
      },
    },
    members: records.map((record) => ({
      path: record.path,
      upstreamUrl: record.upstreamUrl,
      byteSize: record.byteSize,
      sha256: record.sha256,
      selectedLicenses: record.selectedLicenses,
    })),
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const allMembers = [...records, { path: 'MANIFEST.json', contents: manifestBytes }].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
  const files = Object.create(null);
  for (const member of allMembers) files[member.path] = member.contents;
  const archive = zipSync(files, { level: 0, mtime: FIXED_MTIME });

  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, archive);
  console.log(`[notices-sources] Wrote ${output}`);
  console.log(`[notices-sources] ${allMembers.length} members, ${archive.length} bytes, SHA-256 ${sha256(archive)}`);
}

main().catch((error) => {
  console.error(`[notices-sources] ${error.message}`);
  process.exitCode = 1;
});
