import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bundledEngineOptions } from '../../desktop/engine-launch.mjs';

const [omrArgument, reportArgument, ...extra] = process.argv.slice(2);
const requireAudiveris = extra.length === 1 && extra[0] === '--require-audiveris';
if (process.platform !== 'win32' || !omrArgument || !reportArgument || (extra.length && !requireAudiveris)) {
  throw new Error(
    'Usage (on Windows): node scripts/desktop/windows-unicode-probe.mjs <staged OMR dir> <report.json> [--require-audiveris]',
  );
}

const omr = await realpath(omrArgument);
const report = path.resolve(reportArgument);
const engine = JSON.parse(await readFile(path.join(omr, 'engine.json'), 'utf8'));
if (engine.java !== 'java/bin/java.exe' || (engine.launcher && engine.launcher !== 'bin/scorecraft-omr.exe')) {
  throw new Error('Unexpected Windows engine executable paths');
}
const entry = engine.launcher ?? engine.java;
const sha256 = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
const vendorJavaSha256 = await sha256(path.join(omr, engine.java));
const launcherSha256 = entry === engine.java ? vendorJavaSha256 : await sha256(path.join(omr, entry));
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
const system32 = path.join(systemRoot, 'System32');
const acp = spawnSync(
  path.join(system32, 'reg.exe'),
  ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'],
  { encoding: 'utf8', windowsHide: true, timeout: 10_000 },
);
const ansiCodePage = acp.status === 0 ? (/\bACP\s+REG_SZ\s+(\d+)/i.exec(acp.stdout)?.[1] ?? null) : null;
const encode = (value) => Array.from(value, (character) => character.codePointAt(0).toString(16)).join(',');

const java = `
import java.nio.file.Files;
import java.nio.file.Path;
class UnicodeProbe {
  static String points(String value) {
    return String.join(",", value.codePoints().mapToObj(Integer::toHexString).toList());
  }
  public static void main(String[] args) {
    System.out.println("PROBE property=" + points(System.getProperty("scorecraft.probe")));
    System.out.println("PROBE argument=" + points(args[0]));
    System.out.println("PROBE filename=" + points(args[1]));
    System.out.println("PROBE nativeEncoding=" + System.getProperty("native.encoding"));
    try {
      System.out.println("PROBE homeMatchesWorkingDirectory=" + Files.isSameFile(Path.of(System.getProperty("user.home")), Path.of(".")));
    } catch (Exception error) {
      System.out.println("PROBE homeError=" + error.getClass().getSimpleName());
    }
    try {
      System.out.println("PROBE fileContents=" + points(Files.readString(Path.of(args[1]))));
    } catch (Exception error) {
      System.out.println("PROBE fileError=" + error.getClass().getSimpleName());
    }
  }
}
`;

// Only emit our probe protocol and named JVM failure categories. Raw JVM errors
// include absolute paths, which aren't needed in a published CI artifact.
const diagnosticCategories = [
  ['java-home', /could not find java\.dll|could not find java se runtime environment|could not open.*jvm\.cfg/i],
  ['vm-boot', /error occurred during initialization of vm|could not create the java virtual machine/i],
  ['launcher', /scorecraft-omr:|command line encoding conversion failure/i],
  ['source', /could not find or load main class|source file not found|compilation failed/i],
];
const scratch = await realpath(await mkdtemp(path.join(tmpdir(), 'scorecraft-unicode-')));
const cases = [];
const audiveris = [];

function auditAudiveris(root, profile, name) {
  const redactions = [
    [scratch, '<probe scratch>'],
    [omr, '<staged OMR>'],
    [process.env.USERPROFILE, '<runner home>'],
  ].filter(([actual]) => actual);
  function scrub(value = '') {
    for (const [actual, label] of redactions) {
      for (const separator of ['\\', '/']) {
        const normalized = actual.replace(/[\\/]/g, separator);
        value = value.replaceAll(normalized, label).replaceAll(encodeURI(normalized), label);
      }
    }
    return value.slice(-8_192);
  }
  try {
    const engineOptions = bundledEngineOptions(root, profile);
    function invoke(flag, alternateHeadless = false) {
      const prefix = alternateHeadless
        ? engineOptions.argsPrefix.map((arg) =>
            arg === '-Djava.awt.headless=true' ? '-Djava.awt.headless=false' : arg,
          )
        : engineOptions.argsPrefix;
      const child = spawnSync(engineOptions.bin, [...prefix, flag], {
        cwd: engineOptions.root ?? profile,
        env: alternateHeadless
          ? engineOptions.env
          : { ...engineOptions.env, JAVA_TOOL_OPTIONS: '-Djava.awt.headless=true' },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30_000,
        maxBuffer: 1024 * 1024,
      });
      audiveris.push({
        name,
        flag,
        ...(alternateHeadless ? { headless: false } : {}),
        exitCode: child.status,
        processError: child.error?.code,
        stdout: scrub(child.stdout),
        stderr: scrub(child.stderr),
      });
      return child.status;
    }
    const help = invoke('-help');
    invoke('-batch');
    invoke('-version');
    if (help !== 0) invoke('-help', true);
  } catch (error) {
    audiveris.push({ name, preparationError: scrub(error.message) });
  }
}
try {
  const ascii = path.join(scratch, 'ASCII Profile');
  const unicode = path.join(scratch, '乐谱 Profile');
  const unicodeResources = path.join(scratch, '谱间 Install');
  const unicodeInstall = path.join(unicodeResources, 'omr');
  const marker = '乐谱🎵';
  const inputs = [
    { name: 'ascii-control', root: omr, profile: ascii, text: 'ascii-control', file: 'probe.txt' },
    { name: 'unicode-profile', root: omr, profile: unicode, text: marker, file: '谱面.txt' },
    { name: 'unicode-install', root: unicodeInstall, profile: ascii, text: 'ascii-control', file: 'probe.txt' },
    { name: 'unicode-install-and-profile', root: unicodeInstall, profile: unicode, text: marker, file: '谱面.txt' },
  ];
  for (const { profile, file } of inputs.slice(0, 2)) {
    await mkdir(profile);
    await writeFile(path.join(profile, 'UnicodeProbe.java'), java);
    await writeFile(path.join(profile, file), marker);
  }
  let preparationError;
  try {
    // Copy the actual runtime rather than creating an alias for an ASCII install.
    await mkdir(unicodeInstall, { recursive: true });
    const options = { recursive: true, errorOnExist: true, force: false };
    for (const item of ['java', 'app', 'tessdata', 'engine.json', ...(engine.launcher ? ['bin'] : [])]) {
      await cp(path.join(omr, item), path.join(unicodeInstall, item), options);
    }
  } catch (error) {
    preparationError = error.code ?? error.name;
  }
  for (const input of inputs) {
    if (input.root === unicodeInstall && preparationError) {
      cases.push({ name: input.name, passed: false, preparationError });
      continue;
    }
    const child = spawnSync(
      path.join(input.root, entry),
      [
        '-Dfile.encoding=UTF-8',
        `-Dscorecraft.probe=${input.text}`,
        `-Duser.home=${input.profile}`,
        'UnicodeProbe.java',
        input.text,
        input.file,
      ],
      {
        cwd: input.profile,
        env: { SystemRoot: systemRoot, PATH: system32, TMP: input.profile, TEMP: input.profile },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 45_000,
        maxBuffer: 1024 * 1024,
      },
    );
    const expected = {
      property: encode(input.text),
      argument: encode(input.text),
      filename: encode(input.file),
      homeMatchesWorkingDirectory: 'true',
      fileContents: encode(marker),
    };
    const probe = Object.fromEntries(
      Array.from((child.stdout ?? '').matchAll(/^PROBE ([A-Za-z]+)=([a-zA-Z0-9,-]+)\r?$/gm), (match) => [
        match[1],
        match[2],
      ]),
    );
    const diagnostic = diagnosticCategories
      .filter(([, pattern]) => pattern.test(child.stderr ?? ''))
      .map(([name]) => name);
    cases.push({
      name: input.name,
      passed: child.status === 0 && Object.entries(expected).every(([key, value]) => probe[key] === value),
      exitCode: child.status,
      processError: child.error?.code,
      diagnostic,
      expected,
      probe,
    });
  }
  if (engine.launcher) {
    auditAudiveris(path.dirname(omr), ascii, 'ascii-control');
    auditAudiveris(path.dirname(omr), unicode, 'unicode-profile');
    if (!preparationError) auditAudiveris(unicodeResources, unicode, 'unicode-install-and-profile');
  }
} finally {
  // scratch is the canonical absolute directory created by mkdtemp above.
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}

const result = { ansiCodePage, executable: entry, vendorJavaSha256, launcherSha256, cases, audiveris };
const json = `${JSON.stringify(result, null, 2)}\n`;
await mkdir(path.dirname(report), { recursive: true });
await writeFile(report, json);
console.log(json);
const unicodeFailed = !ansiCodePage || cases.some(({ passed }) => !passed);
if (unicodeFailed) {
  console.warn('Windows Unicode probe found a mismatch or could not read the ACP. See its JSON report.');
}
if (requireAudiveris) {
  const help = audiveris.filter(({ flag, headless }) => flag === '-help' && headless !== false);
  if (
    unicodeFailed ||
    help.length !== 3 ||
    help.some(({ exitCode, stdout, stderr }) => exitCode !== 0 || !/Audiveris/i.test(`${stdout}\n${stderr}`))
  ) {
    console.error(
      'Staged Windows recognition engine failed its Unicode or Audiveris startup check. See the JSON report.',
    );
    process.exitCode = 1;
  }
}
