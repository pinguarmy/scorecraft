import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const jaiCore = 'jai-core-1.1.3.jar';
const jaiSha256 = '8b696cf067533545f44c2f68339e24ab1a2669153ed2081aa5be8749f4d592bf';
const auditedAudiveris = new Set([
  '9b35257edea808ec80a8bcd48882d174b107152d9640b5ca33e1365593cff2a5', // macOS and Linux
  '47d8e482d6566ebb64d5e8bd121f6a381ca8cef27521000b861885a19413b428', // Windows
]);
const imageIo = ['jai-imageio-core-1.4.0.jar', 'jai-imageio-jpeg2000-1.4.0.jar'];
const cfgEntry = /^app\.classpath=\$APPDIR[/\\]jai-core-1\.1\.3\.jar(?:\r?\n|$)/gm;
const legacyJar = /^jai[-_](?:core|codec)[-_.]/i;

export const audiverisOmissions = Object.freeze([jaiCore]);

async function requireFile(path) {
  const info = await lstat(path);
  if (!info.isFile() || !info.size) throw new Error(`Invalid Audiveris file: ${path}`);
  return path;
}

async function sha256(path) {
  return createHash('sha256')
    .update(await readFile(await requireFile(path)))
    .digest('hex');
}

async function checkAuditedApp(appDir) {
  if (!(await lstat(appDir)).isDirectory()) throw new Error(`Not an Audiveris application directory: ${appDir}`);
  if (!auditedAudiveris.has(await sha256(join(appDir, 'audiveris.jar')))) {
    throw new Error('Legacy JAI omission was only audited for the pinned Audiveris 5.11.0 JARs');
  }
  await Promise.all(imageIo.map((jar) => requireFile(join(appDir, jar))));
}

// Audiveris 5.11.0 uses Java2D, ImageJ, PdfBox and ImageIO. Keep the separate
// ImageIO plugins (including JPEG 2000); only the unused legacy JAI is omitted.
// Call only on a private scratch copy extracted from a checksum-pinned installer.
export async function omitJaiCoreFromApp(directory) {
  const appDir = resolve(directory);
  await checkAuditedApp(appDir);
  const jar = join(appDir, jaiCore);
  if ((await sha256(jar)) !== jaiSha256) throw new Error(`Unexpected legacy JAI JAR: ${jar}`);
  const cfgFile = await requireFile(join(appDir, 'Audiveris.cfg'));
  const cfg = await readFile(cfgFile, 'utf8');
  if (Array.from(cfg.matchAll(cfgEntry)).length !== 1) throw new Error('Unexpected legacy JAI classpath');
  const updated = cfg.replace(cfgEntry, '');
  checkConfig(updated);
  await writeFile(cfgFile, updated);
  await unlink(jar);
  await checkOmission(appDir, updated);
}

function checkConfig(cfg) {
  if (/^app\.classpath=.*[/\\]jai[-_](?:core|codec)[-_.]/im.test(cfg)) {
    throw new Error('Legacy JAI remains in the Audiveris classpath');
  }
}

async function checkOmission(appDir, cfg) {
  checkConfig(cfg);
  if ((await readdir(appDir)).some((entry) => legacyJar.test(entry))) {
    throw new Error('Legacy JAI remains in the Audiveris application directory');
  }
}

export async function assertJaiCoreOmitted(directory) {
  const appDir = resolve(directory);
  await checkAuditedApp(appDir);
  await checkOmission(appDir, await readFile(await requireFile(join(appDir, 'Audiveris.cfg')), 'utf8'));
}
