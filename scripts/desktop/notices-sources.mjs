#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { unzipSync, zipSync } from 'fflate';

const USAGE =
  'Usage: node scripts/desktop/notices-sources.mjs --output <zip path> --scorecraft-source <ScoreCraft source.zip>';
const SCORECRAFT_URL = 'https://github.com/pinguarmy/scorecraft';
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 120_000;
const MAX_SCORECRAFT_BYTES = 512 * 1024 * 1024;
const MAX_REPOSITORY_BYTES = 256 * 1024 * 1024;
const MAX_MAVEN_BYTES = 64 * 1024 * 1024;
const MAX_LICENSE_BYTES = 8 * 1024 * 1024;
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

const licenseTexts = [
  ['AGPL-3.0', 'AGPL-3.0.txt', 'https://www.gnu.org/licenses/agpl-3.0.txt'],
  ['GPL-3.0', 'GPL-3.0.txt', 'https://www.gnu.org/licenses/gpl-3.0.txt'],
  ['LGPL-2.1', 'LGPL-2.1.txt', 'https://www.gnu.org/licenses/old-licenses/lgpl-2.1.txt'],
  ['LGPL-3.0', 'LGPL-3.0.txt', 'https://www.gnu.org/licenses/lgpl-3.0.txt'],
  ['EPL-1.0', 'EPL-1.0.html', 'https://www.eclipse.org/legal/epl-v10.html'],
  ['EPL-2.0', 'EPL-2.0.html', 'https://www.eclipse.org/legal/epl-v20.html'],
  ['CDDL-1.1+GPL-2.0-CE', 'CDDL+GPL-1.1.txt', 'https://oss.oracle.com/licenses/CDDL+GPL-1.1'],
].map(([id, name, url]) => ({ id, name, url }));

const readme = `# ScoreCraft non-JVM corresponding-source candidate

This archive contains the explicitly listed source artifacts for ScoreCraft, Audiveris 5.11.0, and the copyleft Java dependencies used by the desktop OMR payload. It is a source asset candidate, not a legal-compliance determination.

Scope: this covers ScoreCraft + Audiveris + copyleft Java dependencies only. JVM source is a separate release asset. Electron and permissively licensed npm sources are not required to be bundled in this asset.

## Contents

- \`scorecraft/ScoreCraft-source.zip\` is the caller-supplied ScoreCraft source archive.
- \`upstream/\` contains source archives for the exact Audiveris and dependency revisions listed in \`MANIFEST.json\`.
- \`maven/\` contains the exact Maven Central \`-sources.jar\` and \`.pom\` pair for every listed GAV. The build checked each sources JAR for nontrivial Java source and, when present, matching Maven \`pom.properties\` coordinates.
- \`licenses/\` contains the official AGPL 3, GPL 3, LGPL 2.1, LGPL 3, EPL 1, EPL 2, and CDDL + GPL 2 Classpath Exception texts.
- \`MANIFEST.json\` maps every other archive member to its upstream URL, byte size, SHA-256, and selected license identifiers. A manifest cannot contain its own cryptographic hash; verify that file with the independently reported archive-level checks.

For dual-licensed upstream projects, the manifest retains the listed alternatives rather than asserting a legal election. GPL 3 is included with the GNU license set even when no member selects it directly.

## Audiveris repackaging recipe

Use the actual staging implementation inside \`scorecraft/ScoreCraft-source.zip\`; do not substitute a generic dependency prune.

1. Unpack the ScoreCraft source and follow \`scripts/desktop/stage-mac-omr.mjs\`, \`stage-win-omr.mjs\`, or \`stage-linux-omr.mjs\` for the target. Those scripts verify the pinned Audiveris installer and extract it in a private scratch directory.
2. Each staging script calls \`omitJaiCoreFromApp\` from \`scripts/desktop/jai-omission.mjs\`. That script checks the audited Audiveris JAR, verifies the expected legacy JAI SHA-256, removes exactly the single \`jai-core-1.1.3.jar\` classpath line from \`Audiveris.cfg\`, and deletes exactly \`jai-core-1.1.3.jar\`.
3. Preserve both \`jai-imageio-core-1.4.0.jar\` and \`jai-imageio-jpeg2000-1.4.0.jar\` unchanged. Do not modify any other JAR. The omission changes only the launcher configuration and removes the unused nonfree legacy JAI JAR.
4. Each stager uses \`scripts/desktop/audiveris-overlay.mjs\` to build a separate AGPL JAR, \`scorecraft-audiveris-compat.jar\`, from the pinned upstream source files and the patches in \`desktop/patches/\`. \`audiveris-5.11.0-scorecraft-guards.patch\` keeps Audiveris going when one part, barline, staff or chord is missing on a page, instead of dropping the page, and when pages read side by side are not all ready; it also keeps every movement when only some pages are read. \`audiveris-5.11.0-scorecraft-pdf-rendering.patch\` renders a PDF page at a multiple of the working resolution and averages it down, so thin lines and small heads survive. \`audiveris-5.11.0-scorecraft-service.patch\` adds the \`ScoreCraftService\` class, which keeps Audiveris loaded between recognitions and lets each recognition set its own PDF resolution. On Windows, \`audiveris-5.11.0-windows-profile.patch\` also lets Audiveris use ScoreCraft's writable folders when Explorer's Documents folder is unavailable. Keep the JAR first on the classpath, before the original Audiveris JAR.
5. Keep the staged integrity checks and smoke tests. They confirm that legacy JAI is absent and both ImageIO JARs remain.

No JAI source or binary is included in this source asset.

## Rebuild

From a ScoreCraft builder checkout with Node and \`fflate\` installed:

\`\`\`sh
node scripts/desktop/notices-sources.mjs \\
  --output scorecraft-non-jvm-corresponding-source.zip \\
  --scorecraft-source scorecraft-source.zip
\`\`\`

Both options are required. Network reads follow bounded redirects, time out, and enforce per-artifact size limits. Members are sorted by path and use a fixed ZIP mtime.
`;

function parseArguments(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== '--output' && argument !== '--scorecraft-source')
      throw new Error(`${USAGE}\nUnknown argument: ${argument}`);
    if (values.has(argument)) throw new Error(`${USAGE}\nDuplicate option: ${argument}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${USAGE}\nMissing value for ${argument}`);
    values.set(argument, value);
    index += 1;
  }
  if (values.size !== 2) throw new Error(USAGE);
  return { output: resolve(values.get('--output')), scorecraftSource: resolve(values.get('--scorecraft-source')) };
}

function checkMemberPath(name) {
  if (
    !name ||
    name.includes('\\') ||
    name.includes('\0') ||
    name.startsWith('/') ||
    /^[a-zA-Z]:/.test(name) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error(`Unsafe archive member path: ${JSON.stringify(name)}`);
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fetchLimited(url, maximumBytes) {
  let current = new URL(url);
  if (current.protocol !== 'https:') throw new Error(`Only HTTPS downloads are allowed: ${url}`);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    let response;
    try {
      response = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { 'user-agent': 'ScoreCraft-notices-sources/1.0', accept: '*/*' },
      });
    } catch (error) {
      throw new Error(`Download failed for ${current.href}: ${error.message}`, { cause: error });
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error(`Redirect without Location for ${current.href}`);
      if (redirects === MAX_REDIRECTS) throw new Error(`Too many redirects for ${url}`);
      current = new URL(location, current);
      if (current.protocol !== 'https:') throw new Error(`Non-HTTPS redirect for ${url}: ${current.href}`);
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Download failed (${response.status}): ${current.href}`);
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maximumBytes) {
      await response.body.cancel();
      throw new Error(`Download exceeds ${maximumBytes} bytes: ${current.href}`);
    }
    const chunks = [];
    let total = 0;
    try {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maximumBytes) {
          await reader.cancel();
          throw new Error(`Download exceeds ${maximumBytes} bytes: ${current.href}`);
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    } catch (error) {
      throw new Error(`Could not read ${current.href}: ${error.message}`, { cause: error });
    }
    if (!total) throw new Error(`Empty download: ${current.href}`);
    return new Uint8Array(Buffer.concat(chunks, total));
  }
  throw new Error(`Too many redirects for ${url}`);
}

function text(bytes) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8');
}

function validateScorecraftSource(bytes) {
  let entries;
  try {
    entries = unzipSync(bytes);
  } catch (error) {
    throw new Error(`ScoreCraft input is not a readable ZIP: ${error.message}`, { cause: error });
  }
  const required = [
    'scorecraft/scripts/desktop/jai-omission.mjs',
    'scorecraft/scripts/desktop/stage-mac-omr.mjs',
    'scorecraft/scripts/desktop/stage-win-omr.mjs',
    'scorecraft/scripts/desktop/stage-linux-omr.mjs',
  ];
  for (const [name, contents] of Object.entries(entries)) {
    checkMemberPath(name);
    if (/\.(?:jar|class)$/i.test(name) || /jai[-_][^/]*\.java$/i.test(name)) {
      throw new Error(`ScoreCraft source input contains a prohibited binary or JAI source: ${name}`);
    }
    if (!contents.length) throw new Error(`Empty file in ScoreCraft source input: ${name}`);
  }
  for (const name of required) {
    if (!entries[name]) throw new Error(`ScoreCraft source input is missing ${name}`);
  }
  const omission = text(entries[required[0]]);
  for (const expected of [
    'omitJaiCoreFromApp',
    'jai-core-1.1.3.jar',
    'jai-imageio-core-1.4.0.jar',
    'jai-imageio-jpeg2000-1.4.0.jar',
  ]) {
    if (!omission.includes(expected)) throw new Error(`ScoreCraft JAI omission script lacks ${expected}`);
  }
  for (const name of required.slice(1)) {
    const staging = text(entries[name]);
    if (!staging.includes('omitJaiCoreFromApp') || !staging.includes('./jai-omission.mjs')) {
      throw new Error(`ScoreCraft staging script does not use the actual JAI omission implementation: ${name}`);
    }
  }
}

function parseProperties(bytes) {
  const values = new Map();
  for (const line of text(bytes).split(/\r?\n/)) {
    if (!line || /^\s*[!#]/.test(line)) continue;
    const match = /^\s*([^:=\s]+)\s*[:=]\s*(.*?)\s*$/.exec(line);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function validateSourceJar(bytes, coordinate) {
  const { group, artifact, version } = coordinate;
  const expectedGav = `${group}:${artifact}:${version}`;
  let entries;
  try {
    entries = unzipSync(bytes, {
      filter: ({ name }) => name.endsWith('.java') || name.endsWith('/pom.properties'),
    });
  } catch (error) {
    throw new Error(`Unreadable sources JAR for ${expectedGav}: ${error.message}`, { cause: error });
  }
  const java = Object.entries(entries).filter(([name]) => name.endsWith('.java'));
  const javaSourceBytes = java.reduce((sum, [, contents]) => sum + contents.length, 0);
  const substantive = java.filter(([, contents]) => {
    if (contents.length < 64) return false;
    return /(?:\bclass\s+[A-Za-z_$]|\binterface\s+[A-Za-z_$]|\benum\s+[A-Za-z_$]|\brecord\s+[A-Za-z_$]|@interface\s*[A-Za-z_$])/.test(
      text(contents),
    );
  });
  if (!substantive.length || javaSourceBytes < 256) {
    throw new Error(`Sources JAR lacks nontrivial Java source for ${expectedGav}`);
  }
  const propertiesName = `META-INF/maven/${group}/${artifact}/pom.properties`;
  let pomPropertiesGav = null;
  if (entries[propertiesName]) {
    const properties = parseProperties(entries[propertiesName]);
    pomPropertiesGav = `${properties.get('groupId')}:${properties.get('artifactId')}:${properties.get('version')}`;
    if (pomPropertiesGav !== expectedGav) {
      throw new Error(`Maven pom.properties mismatch: expected ${expectedGav}, got ${pomPropertiesGav}`);
    }
  }
  return { javaSourceFiles: java.length, javaSourceBytes, pomPropertiesGav };
}

function mavenUrl({ group, artifact, version }, suffix) {
  const filename = `${artifact}-${version}${suffix}`;
  return `https://repo.maven.apache.org/maven2/${group.replaceAll('.', '/')}/${artifact}/${version}/${filename}`;
}

async function main() {
  const { output, scorecraftSource } = parseArguments(process.argv.slice(2));
  if (output === scorecraftSource) throw new Error('Output and ScoreCraft source input must be different files');
  const inputInfo = await lstat(scorecraftSource).catch((error) => {
    throw new Error(`Cannot read ScoreCraft source input: ${scorecraftSource}: ${error.message}`, { cause: error });
  });
  if (!inputInfo.isFile() || !inputInfo.size || inputInfo.size > MAX_SCORECRAFT_BYTES) {
    throw new Error(
      `ScoreCraft source input must be a nonempty regular file no larger than ${MAX_SCORECRAFT_BYTES} bytes`,
    );
  }
  const scorecraftBytes = new Uint8Array(await readFile(scorecraftSource));
  validateScorecraftSource(scorecraftBytes);

  const records = [];
  const paths = new Set();
  function addRecord(path, bytes, upstreamUrl, selectedLicenses, extra = {}) {
    checkMemberPath(path);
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
      ...extra,
    });
  }

  addRecord('scorecraft/ScoreCraft-source.zip', scorecraftBytes, SCORECRAFT_URL, ['AGPL-3.0']);

  for (const repository of repositories) {
    console.log(`[notices-sources] Fetching ${repository.url}`);
    const bytes = await fetchLimited(repository.url, MAX_REPOSITORY_BYTES);
    addRecord(`upstream/${repository.name}-${repository.revision}.tar.gz`, bytes, repository.url, repository.licenses);
  }

  for (const coordinate of coordinates) {
    const { group, artifact, version, licenses } = coordinate;
    const base = `maven/${group.replaceAll('.', '/')}/${artifact}/${version}/${artifact}-${version}`;
    const sourceUrl = mavenUrl(coordinate, '-sources.jar');
    const pomUrl = mavenUrl(coordinate, '.pom');
    console.log(`[notices-sources] Fetching and validating ${group}:${artifact}:${version}`);
    const sourceBytes = await fetchLimited(sourceUrl, MAX_MAVEN_BYTES);
    const sourceValidation = validateSourceJar(sourceBytes, coordinate);
    addRecord(`${base}-sources.jar`, sourceBytes, sourceUrl, licenses, { sourceValidation });
    const pomBytes = await fetchLimited(pomUrl, MAX_MAVEN_BYTES);
    addRecord(`${base}.pom`, pomBytes, pomUrl, licenses);
  }

  for (const license of licenseTexts) {
    console.log(`[notices-sources] Fetching ${license.url}`);
    const bytes = await fetchLimited(license.url, MAX_LICENSE_BYTES);
    addRecord(`licenses/${license.name}`, bytes, license.url, [license.id]);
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
      additionalJar: {
        file: 'scorecraft-audiveris-compat.jar',
        license: 'AGPL-3.0-or-later',
        patches: {
          all: [
            'desktop/patches/audiveris-5.11.0-scorecraft-guards.patch',
            'desktop/patches/audiveris-5.11.0-scorecraft-pdf-rendering.patch',
            'desktop/patches/audiveris-5.11.0-scorecraft-service.patch',
          ],
          windows: ['desktop/patches/audiveris-5.11.0-windows-profile.patch'],
        },
        build: 'scripts/desktop/audiveris-overlay.mjs',
      },
    },
    members: records.map((record) => ({
      path: record.path,
      upstreamUrl: record.upstreamUrl,
      byteSize: record.byteSize,
      sha256: record.sha256,
      selectedLicenses: record.selectedLicenses,
      ...(record.sourceValidation ? { sourceValidation: record.sourceValidation } : {}),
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
  const scratch = await mkdtemp(join(dirname(output), '.notices-sources-'));
  try {
    const temporary = join(scratch, basename(output));
    await writeFile(temporary, archive, { flag: 'wx' });
    await rename(temporary, output);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  console.log(`[notices-sources] Wrote ${output}`);
  console.log(`[notices-sources] ${allMembers.length} members, ${archive.length} bytes, SHA-256 ${sha256(archive)}`);
}

main().catch((error) => {
  console.error(`[notices-sources] ${error.message}`);
  process.exitCode = 1;
});
