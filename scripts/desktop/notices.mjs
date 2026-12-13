// Collects the license notices bundled with a desktop build. package.mjs calls these functions.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { AUDIVERIS_COMMIT, AUDIVERIS_VERSION } from '../pins.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const decoder = new TextDecoder();
const JAI_OMISSION = 'jai-core-1.1.3.jar';

// Reviewed license texts in desktop/notices/, by the key selectionFor uses.
const reviewedNotices = {
  audiveris: 'Audiveris-AGPL-3.0.txt',
  apache: 'Apache-2.0.txt',
  lgpl21: 'LGPL-2.1.txt',
  lgpl3: 'LGPL-3.0.txt',
  gpl3: 'GPL-3.0.txt',
  epl1: 'EPL-1.0.html',
  epl2: 'EPL-2.0.html',
  oracle: 'CDDL-1.1-or-GPL-2.0-CE.txt',
  edl: 'EDL-1.0.txt',
  apfloat: 'apfloat-MIT.txt',
  javacpp: 'JavaCPP-license.txt',
  tesseract: 'Tesseract-Apache-2.0.txt',
  leptonica: 'Leptonica-BSD.txt',
  imagej: 'ImageJ-public-domain.txt',
  githubApi: 'GitHub-API-MIT.txt',
  ccby25: 'CC-BY-2.5.html',
};

const sourceHeaders = {
  jgoodiesForms: {
    gav: 'com.jgoodies:jgoodies-forms:1.9.0',
    member: 'com/jgoodies/forms/layout/FormLayout.java',
    file: 'JGoodies-Forms-BSD.txt',
  },
  jgoodiesLooks: {
    gav: 'com.jgoodies:jgoodies-looks:2.7.0',
    member: 'com/jgoodies/looks/plastic/PlasticLookAndFeel.java',
    file: 'JGoodies-Looks-BSD.txt',
  },
  jgoodiesCommon: {
    gav: 'com.jgoodies:jgoodies-common:1.8.1',
    member: 'com/jgoodies/common/base/Preconditions.java',
    file: 'JGoodies-Common-BSD.txt',
  },
  bsaf: {
    gav: 'org.jdesktop.bsaf:bsaf:1.9.2',
    member: 'org/jdesktop/application/Application.java',
    file: 'BSAF-copyright.txt',
  },
  jcip: {
    gav: 'net.jcip:jcip-annotations:1.0',
    member: 'net/jcip/annotations/GuardedBy.java',
    file: 'JCIP-copyright.txt',
  },
};

// Pin the exact notice bytes reviewed for this release. A redirect or upstream
// page edit must stop packaging rather than silently change legal text.
const expectedNoticeHashes = {
  'Apache-2.0.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'Audiveris-AGPL-3.0.txt': '76a97c878c9c7a8321bb395c2b44d3fe2f8d81314d219b20138ed0e2dddd5182',
  'BSAF-copyright.txt': 'f9cd617f6bfb6ee62ab9449865d3a99cb58b550faf3cb4ca203abf2bf220b3ee',
  'CC-BY-2.5.html': '7d9dd741a629ecd106d847eee3bf9c9fb856d28e55a9a1b0caa422984d9d90db',
  'CDDL-1.1-or-GPL-2.0-CE.txt': '9622cd4b5992f4de5014fba23d272ecb4dac6333923a267c5885f2f75cda5ee1',
  'EDL-1.0.txt': 'eef5f93e13632786895283e3dfd415e552b780b0588e62d100c91dd83d5843b3',
  'EPL-1.0.html': 'a40741b59364cc49449255e9b9bfe1fcfe6a2e7ab4d37ca89db3bacbfb14e9d2',
  'EPL-2.0.html': '928c4a6af7e9cf82589e560f98ffbb6ade7385b59fec8cb4ef36a6bb91cf7018',
  'GPL-3.0.txt': '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986',
  'GitHub-API-MIT.txt': 'c6fc44618d4723b42ab7663fdcf8d9e216b7fb4f1c91ccd6274a3e1f1c8b486b',
  'ImageJ-public-domain.txt': '618725ff649e43605de0fec0a778b4aad24b28c6be9b3cde16295764022f668c',
  'JCIP-copyright.txt': 'a0b1576a8e428e181d135523aa027435e6fd9941e6de21b8973da2bbd16c3db4',
  'JGoodies-Common-BSD.txt': 'b627977cae36d705c3a28de6a4ee87dbd11b46d52d5ab5fc54a595003e2258fb',
  'JGoodies-Forms-BSD.txt': '96f32ed788c52d2a67c25a5a78add4dc25a21d8bf59128eb96e50b47fac74dd2',
  'JGoodies-Looks-BSD.txt': '40b244fcdb45000d1098892bec7c5c1cfa34c088586ccdc110a59005c2069423',
  'JavaCPP-license.txt': 'bd5f6b1276fd448f016115dcd4a39ee6f5e3ce32441a0cccdb9e6370e9df5434',
  'LGPL-2.1.txt': '20e50fe7aae3e56378ebf0417d9de904f55a0e61e4df315333e632a4d3555d95',
  'LGPL-3.0.txt': 'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118',
  'Leptonica-BSD.txt': '87829abb5bbb00b55a107365da89e9a33f86c4250169e5a1e5588505be7d5806',
  'Tesseract-Apache-2.0.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'apfloat-MIT.txt': 'e94c9f0cd9adfea85542910435b5dbe6135cff30181386acbe69a4abf1eb1815',
};

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function copyReviewedNotice(name, output) {
  const bytes = await readFile(path.join(root, 'desktop', 'notices', name));
  if (digest(bytes) !== expectedNoticeHashes[name]) throw new Error(`Unexpected license text: ${name}`);
  await writeFile(path.join(output, 'external', name), bytes);
}

async function walk(directory) {
  const result = [];
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const item = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(item);
      else if (entry.isFile()) result.push(item);
    }
  }
  await visit(directory);
  return result;
}

function legalEntry(name) {
  const base = name.split('/').pop().toUpperCase();
  return (
    /^(LICENSE|LICENCE|NOTICE|COPYING|COPYRIGHT)(\.|$)/.test(base) ||
    /^(LICENSE|LICENCE|NOTICE|COPYRIGHT)[_-]/.test(base) ||
    /^(FASTDOUBLEPARSER|THIRDPARTY)[_-](LICENSE|NOTICE)/.test(base)
  );
}

function pomCoordinates(entries) {
  const propertiesName = Object.keys(entries).find((name) => /^META-INF\/maven\/.*\/pom\.properties$/.test(name));
  if (!propertiesName) return null;
  const properties = Object.fromEntries(
    decoder
      .decode(entries[propertiesName])
      .split(/\r?\n/)
      .filter((line) => /^[\w.]+=/.test(line))
      .map((line) => line.split(/=(.*)/, 2)),
  );
  return properties.groupId && properties.artifactId && properties.version
    ? `${properties.groupId}:${properties.artifactId}:${properties.version}`
    : null;
}

function selectionFor(jar) {
  if (jar === 'audiveris.jar' || jar === 'scorecraft-audiveris-compat.jar') return ['audiveris'];
  if (/^apfloat-/.test(jar)) return ['apfloat'];
  if (/^bsaf-/.test(jar)) return ['lgpl21', 'header:bsaf'];
  if (/^eventbus-/.test(jar)) return ['apache'];
  if (/^ij-1\.54p\.jar$/.test(jar)) return ['imagej'];
  if (/^github-api-/.test(jar)) return ['githubApi'];
  if (/^istack-commons-runtime-4\./.test(jar)) return ['edl'];
  if (/^javacpp-/.test(jar)) return ['javacpp'];
  if (/^javassist-/.test(jar)) return ['apache'];
  if (/^jaxb-(core|impl)-2\./.test(jar)) return ['oracle'];
  if (/^jfreechart-/.test(jar)) return ['lgpl21'];
  if (/^jgoodies-forms-/.test(jar)) return ['header:jgoodiesForms'];
  if (/^jgoodies-looks-/.test(jar)) return ['header:jgoodiesLooks'];
  if (/^jgoodies-common-/.test(jar)) return ['header:jgoodiesCommon'];
  if (/^jgrapht-core-/.test(jar)) return ['epl2', 'lgpl21'];
  if (/^jheaps-/.test(jar) || /^jsr305-/.test(jar)) return ['apache'];
  if (/^jcip-annotations-/.test(jar)) return ['ccby25', 'header:jcip'];
  if (/^leptonica-/.test(jar)) return ['javacpp', 'leptonica'];
  if (/^tesseract-/.test(jar)) return ['javacpp', 'tesseract'];
  if (/^logback-/.test(jar)) return ['epl1', 'lgpl21'];
  if (/^proxymusic-/.test(jar)) return ['lgpl3', 'gpl3'];
  if (/^reflections-/.test(jar)) return ['apache'];
  if (/^jama-/.test(jar)) return [];
  return null;
}

async function collectNpm(metafile, output) {
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
  const packageDirs = new Set();
  const metadata = JSON.parse(await readFile(path.resolve(metafile), 'utf8'));
  if (!metadata.inputs || typeof metadata.inputs !== 'object')
    throw new Error('Invalid esbuild metafile: inputs missing');
  for (const input of Object.keys(metadata.inputs)) {
    const parts = path.relative(root, path.resolve(root, input)).split(path.sep);
    const index = parts.lastIndexOf('node_modules');
    if (index < 0 || !parts[index + 1]) continue;
    const count = parts[index + 1].startsWith('@') ? 3 : 2;
    if (!parts[index + count - 1]) continue;
    packageDirs.add(path.join(root, ...parts.slice(0, index + count)));
  }
  let inventoryBasis = 'esbuild main-process inputs';

  const webRoots = ['@xmldom/xmldom', 'fflate', 'react', 'react-dom'];
  const pending = webRoots.map((name) => path.join(root, 'node_modules', name));
  const visited = new Set();
  while (pending.length) {
    const directory = pending.pop();
    if (visited.has(directory)) continue;
    visited.add(directory);
    packageDirs.add(directory);
    const relative = path.relative(root, directory).split(path.sep).join('/');
    const locked = lock.packages[relative];
    if (!locked) throw new Error(`Frontend package missing from package-lock: ${relative}`);
    for (const dependency of Object.keys(locked.dependencies || {})) {
      pending.push(path.join(root, 'node_modules', dependency));
    }
  }
  inventoryBasis +=
    '; plus browser source roots (@xmldom/xmldom, fflate, react, react-dom) and their locked runtime dependencies; OSMD browser closure is in score-rendering.txt';

  const inventory = [];
  for (const directory of [...packageDirs].sort()) {
    const manifestPath = path.join(directory, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const files = await readdir(directory, { withFileTypes: true });
    const notices = files
      .filter((entry) => entry.isFile() && legalEntry(entry.name))
      .map((entry) => entry.name)
      .sort();
    if (!notices.length)
      throw new Error(`No license file for bundled npm package ${manifest.name}@${manifest.version}: ${directory}`);
    const destination = path.join(output, 'npm', `${manifest.name.replaceAll('/', '__')}-${manifest.version}`);
    await mkdir(destination, { recursive: true });
    for (const name of notices) await copyFile(path.join(directory, name), path.join(destination, name));
    inventory.push({ name: manifest.name, version: manifest.version, license: manifest.license ?? null, notices });
  }
  await writeFile(
    path.join(output, 'npm-inventory.json'),
    `${JSON.stringify({ basis: inventoryBasis, packages: inventory }, null, 2)}\n`,
  );
  return inventory.length;
}

/** Electron and Chromium notices must survive packaging. */
export async function verifyElectron(appRoot, platform) {
  const directory =
    platform === 'darwin' ? path.join(path.resolve(appRoot), 'Contents', 'Resources') : path.resolve(appRoot);
  const expected = ['LICENSE.electron.txt', 'LICENSES.chromium.html'];
  for (const name of expected) {
    const file = path.join(directory, name);
    const bytes = await readFile(file);
    if (!bytes.length) throw new Error(`Empty Electron notice: ${file}`);
    if (name === 'LICENSE.electron.txt' && !bytes.toString('utf8').includes('Electron contributors')) {
      throw new Error(`Unexpected Electron license: ${file}`);
    }
    if (name === 'LICENSES.chromium.html' && !bytes.toString('utf8').includes('Chromium')) {
      throw new Error(`Unexpected Chromium notice: ${file}`);
    }
    console.log(`${name}: ${bytes.length} bytes, sha256 ${digest(bytes)}`);
  }
}

/** Write the notices for one desktop build of the OMR stage at `omr` into `output`. */
export async function generateNotices({ output, omr, platform, arch, npmMetafile }) {
  const errors = [];
  const files = await walk(omr);
  const mainJar = files.find((file) => path.basename(file) === 'audiveris.jar');
  if (!mainJar) throw new Error(`Audiveris classpath not found under ${omr}`);
  const appDirectory = path.dirname(mainJar);
  const jars = files.filter((file) => path.dirname(file) === appDirectory && file.endsWith('.jar')).sort();
  const legalDirectory = files.find((file) => /(^|[/\\])legal[/\\]java\.base[/\\]LICENSE$/.test(file));
  if (!legalDirectory) errors.push(`Bundled JVM legal/java.base/LICENSE is missing under ${omr}`);
  const stage = JSON.parse(await readFile(path.join(omr, 'stage.json'), 'utf8'));
  if ((stage.audiverisVersion || stage.version) !== AUDIVERIS_VERSION)
    errors.push(`stage.json does not identify Audiveris ${AUDIVERIS_VERSION}`);
  const jaiFiles = files.filter((file) =>
    /^(jai-core-1\.1\.3\.jar|jai_core\.jar|jai_codec\.jar|mlibwrapper_jai.*)$/i.test(path.basename(file)),
  );
  if (jaiFiles.length) {
    errors.push(`Nonfree Sun JAI files remain: ${jaiFiles.map((file) => path.relative(omr, file)).join(', ')}`);
  }
  if (!(stage.audiverisOmissions || []).includes(JAI_OMISSION)) {
    errors.push(`stage.json does not record omission of ${JAI_OMISSION}`);
  }

  await mkdir(path.join(output, 'external'), { recursive: true });
  await mkdir(path.join(output, 'jar-notices'), { recursive: true });
  await copyFile(path.join(root, 'LICENSE'), path.join(output, 'ScoreCraft-AGPL-3.0.txt'));
  await copyFile(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(output, 'THIRD_PARTY_NOTICES.md'));
  await copyFile(path.join(root, 'docs', 'DESKTOP_LICENSES.md'), path.join(output, 'DESKTOP_LICENSES.md'));

  const jarInventory = [];
  const requiredNotices = new Set(['audiveris']);
  const requiredHeaders = new Set();
  for (const jar of jars) {
    const name = path.basename(jar);
    const bytes = await readFile(jar);
    const entries = unzipSync(bytes, {
      filter: (file) => legalEntry(file.name) || /^META-INF\/maven\/.*\/pom\.(xml|properties)$/.test(file.name),
    });
    const legalNames = Object.keys(entries).filter(legalEntry).sort();
    const selection = selectionFor(name);
    if (!legalNames.length && selection === null) {
      errors.push(`No embedded or curated notice mapping for ${name}`);
    }
    for (const key of selection || []) {
      if (key.startsWith('header:')) requiredHeaders.add(key.slice(7));
      else requiredNotices.add(key);
    }
    const destination = path.join(output, 'jar-notices', name.replace(/\.jar$/, ''));
    await mkdir(destination, { recursive: true });
    for (const entryName of legalNames) {
      const outputName = entryName
        .split('/')
        .map((part) => part.replace(/[^\w.-]/g, '_'))
        .join('__');
      await writeFile(path.join(destination, outputName), entries[entryName]);
    }
    jarInventory.push({
      file: path.relative(omr, jar),
      sha256: digest(bytes),
      coordinates: pomCoordinates(entries),
      embeddedNotices: legalNames,
      curatedNotices: selection || [],
    });
  }
  for (const key of requiredNotices) await copyReviewedNotice(reviewedNotices[key], output);
  for (const key of requiredHeaders) await copyReviewedNotice(sourceHeaders[key].file, output);

  const tessdataLicense = files.find((file) => /(^|[/\\])tessdata[/\\]LICENSE$/.test(file));
  if (!tessdataLicense) errors.push('tessdata/LICENSE is missing');
  else await copyFile(tessdataLicense, path.join(output, 'tessdata-Apache-2.0.txt'));
  const tessdataSource = files.find((file) => /(^|[/\\])tessdata[/\\]SOURCE\.txt$/.test(file));
  if (!tessdataSource) errors.push('tessdata/SOURCE.txt is missing');
  else await copyFile(tessdataSource, path.join(output, 'tessdata-SOURCE.txt'));

  await mkdir(path.join(output, 'media'), { recursive: true });
  for (const [source, destination] of [
    ['public/licenses/score-rendering.txt', 'score-rendering.txt'],
    ['public/audio/piano/LICENSE.txt', 'media/Salamander-CC-BY-3.0.txt'],
    ['public/audio/piano/README.md', 'media/Salamander-README.md'],
    ['public/audio/instruments/UPSTREAM-LICENSE.md', 'media/Tonejs-instruments-LICENSE.md'],
    ['public/audio/instruments/UPSTREAM-sample-source-info.txt', 'media/Tonejs-sample-sources.txt'],
    ['public/samples/README.md', 'media/ScoreCraft-samples-CC0.md'],
  ]) {
    await copyFile(path.join(root, source), path.join(output, destination));
  }
  const npmCount = await collectNpm(npmMetafile, output);

  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const sourceManifest = {
    audiveris: {
      version: AUDIVERIS_VERSION,
      commit: AUDIVERIS_COMMIT,
      archive: `https://github.com/Audiveris/audiveris/archive/${AUDIVERIS_COMMIT}.tar.gz`,
      omittedUnusedNonfreeDependency: JAI_OMISSION,
      ...(platform === 'win32' ? { windowsProfileCompatibilityOverlay: stage.audiverisOverlay } : {}),
    },
    nonJvmSourceAsset: `ScoreCraft-${packageJson.version}-omr-nonjvm-sources.zip`,
    java: stage.java || null,
    releaseDirections:
      'Publish the ScoreCraft source, non-JVM OMR source and JVM source assets beside every binary on the same release page. Upstream links are provenance, not a substitute for the release assets.',
  };
  await writeFile(path.join(output, 'source-manifest.json'), `${JSON.stringify(sourceManifest, null, 2)}\n`);
  await writeFile(
    path.join(output, 'java-inventory.json'),
    `${JSON.stringify({ platform, arch, jars: jarInventory }, null, 2)}\n`,
  );
  await writeFile(
    path.join(output, 'notices-manifest.json'),
    `${JSON.stringify({ platform, arch, jarCount: jars.length, npmCount }, null, 2)}\n`,
  );
  if (errors.length) throw new Error(`Notice validation failed:\n- ${errors.join('\n- ')}`);
  console.log(`[notices] ${jars.length} Java JARs, ${npmCount} npm packages, output ${output}`);
}
