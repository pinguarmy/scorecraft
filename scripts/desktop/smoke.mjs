import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DOMParser } from '@xmldom/xmldom';
import { _electron as electron, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const installedPaths = {
  darwin: `desktop-release/${process.arch === 'arm64' ? 'mac-arm64' : 'mac'}/ScoreCraft.app/Contents/MacOS/ScoreCraft`,
  win32: 'desktop-release/win-unpacked/ScoreCraft.exe',
  linux: 'desktop-release/linux-unpacked/scorecraft',
};
const startupTimeout = 90_000;
const recognitionTimeout = 330_000;
const appUrl = 'scorecraft://app/';
const win = process.platform === 'win32';

// Use the OS process table, not a fake launcher or a test-only hook in the app.
async function engineChild(parent, executable) {
  if (win) {
    const powerShell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const { stdout } = await exec(
      powerShell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter 'ParentProcessId = ${parent}' | Where-Object { $_.CommandLine -like '*-export*' } | ForEach-Object { $_.ExecutablePath }`,
      ],
      { windowsHide: true, timeout: 10_000 },
    );
    return stdout.split(/\r?\n/).some((candidate) => candidate.toLowerCase() === executable.toLowerCase());
  }
  const { stdout } = await exec('/bin/ps', ['-axww', '-o', 'ppid=,command='], { timeout: 10_000 });
  return stdout.split('\n').some((line) => {
    const [_, ppid, command] = line.match(/^\s*(\d+)\s+(.*)$/) ?? [];
    return Number(ppid) === parent && command.startsWith(`${executable} `) && /(?:^|\s)-export(?:\s|$)/.test(command);
  });
}

async function observeEngine(parent, executable, signal) {
  while (!signal.aborted) {
    if (await engineChild(parent, executable)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

function cleanEnvironment(userData) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(PATH$|AUDIVERIS|JAVA|JDK|_JAVA|CLASSPATH$|TESSDATA|SCORECRAFT|ELECTRON_|NODE_)/i.test(key),
    ),
  );
  // No developer toolchain or system Java on the search path. On Windows, absolute
  // paths are used for the app, the bundled JVM and the process table query.
  return {
    ...env,
    PATH: userData,
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    LANGUAGE: 'en_US:en',
    SCORECRAFT_DESKTOP_USER_DATA: userData,
    SCORECRAFT_DESKTOP_ENGINE_DIAGNOSTICS: '1',
  };
}

async function getJSON(page, url) {
  return page.evaluate(async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(75_000) });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
    return response.json();
  }, url);
}

async function getBytes(page, url) {
  const result = await page.evaluate(async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      data: bytes.toBase64(),
      disposition: response.headers.get('content-disposition'),
      type: response.headers.get('content-type'),
    };
  }, url);
  return { ...result, data: Buffer.from(result.data, 'base64') };
}

function notationIn(bytes) {
  let xml = bytes.toString('utf8');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const archive = unzipSync(bytes);
    const container = strFromU8(archive['META-INF/container.xml']);
    const entry = container.match(/full-path="([^"]+)"/)?.[1];
    assert.ok(entry && archive[entry], 'MXL must point to its MusicXML score');
    xml = strFromU8(archive[entry]);
  }
  const score = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  assert.equal(score.tagName, 'score-partwise');
  const measures = score.getElementsByTagName('measure').length;
  const notes = Array.from(score.getElementsByTagName('pitch'));
  const pitches = new Set(notes.map((note) => note.textContent.replace(/\s/g, ''))).size;
  // First Light is eight measures. Require most of the page and multiple pitches,
  // not an empty score, a single chord, or exact notation from one engine build.
  assert.ok(
    measures >= 6 && notes.length >= 24 && pitches >= 8,
    `Incomplete score: ${measures} measures, ${notes.length} notes, ${pitches} pitches`,
  );
  return { measures, notes: notes.length, pitches };
}

async function installedFiles(app, executable, userData) {
  const running = await app.evaluate(({ app }) => ({
    packaged: app.isPackaged,
    pid: process.pid,
    executable: process.execPath,
    resources: process.resourcesPath,
    userData: app.getPath('userData'),
    version: app.getVersion(),
  }));
  assert.equal(running.packaged, true);
  assert.equal(await realpath(running.executable), executable);
  assert.equal(await realpath(running.userData), userData);
  const expectedResources = path.resolve(
    path.dirname(executable),
    process.platform === 'darwin' ? '../Resources' : 'resources',
  );
  assert.equal(await realpath(running.resources), await realpath(expectedResources));
  const omr = await realpath(path.join(running.resources, 'omr'));
  const manifest = JSON.parse(await readFile(path.join(omr, 'engine.json'), 'utf8'));
  async function bundled(relative) {
    assert.equal(typeof relative, 'string');
    const file = await realpath(path.resolve(omr, relative));
    assert.ok(file.startsWith(omr + path.sep), `Engine file outside the package: ${file}`);
    return file;
  }
  assert.ok(manifest.classpath.length > 0);
  await Promise.all(manifest.classpath.map(bundled));
  await bundled('tessdata/eng.traineddata');
  const java = await bundled(manifest.java);
  let javaRuntime;
  let launcher = java;
  if (win) {
    assert.equal(manifest.launcher, 'bin/scorecraft-omr.exe');
    assert.equal(manifest.java, 'java/bin/java.exe');
    launcher = await bundled(manifest.launcher);
    // Keep the native result tied to the Windows JDK that is actually shipped.
    const release = await readFile(await bundled('java/release'), 'utf8');
    assert.match(release, /^IMPLEMENTOR="Microsoft"\r?$/m);
    javaRuntime = /^JAVA_RUNTIME_VERSION="([^\n"\r]+)"\r?$/m.exec(release)?.[1];
    assert.ok(javaRuntime, 'Packaged Microsoft JDK release metadata must identify the runtime version');
  }
  return { pid: running.pid, version: running.version, java, javaRuntime, launcher };
}

async function verifyPlayback(page, output) {
  const responses = [];
  page.on('response', (response) => responses.push({ url: response.url(), status: response.status() }));
  await page.addInitScript({ path: path.join(root, 'scripts/inspect-audio.mjs') });
  await page.reload({ timeout: startupTimeout });
  await expect(page.getByRole('heading', { name: 'Start with a score' })).toBeVisible();
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toHaveText(/First Light/);
  await expect(page.locator('.score-render-host svg').first()).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => page.evaluate(() => window.__scorecraftAudioRms()), { timeout: 15_000 })
    .toBeGreaterThan(0.001);
  const live = await page.evaluate(() => window.__scorecraftAudio.events);
  assert.ok(live.some((event) => event.type === 'sample' && !event.offline && event.channels === 2));
  assert.ok(
    live.every((event) => event.type === 'sample'),
    'demo must not fall back to synthesized notes',
  );
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  assert.ok(
    responses.some(({ url, status }) => url.startsWith(appUrl) && /\/assets\/[^/]+\.js$/.test(url) && status === 200),
  );
  const samples = new Set(
    responses
      .filter(({ url, status }) => url.startsWith(appUrl) && /\/audio\/piano\/[^/]+\.mp3$/.test(url) && status === 200)
      .map(({ url }) => url),
  );
  assert.ok(samples.size > 0, 'playback must fetch bundled piano recordings');

  const details = page.locator('details.export-settings');
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
  async function exportFile(button, extension) {
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: new RegExp(`^${button}`) }).click(),
    ]);
    assert.equal(path.extname(download.suggestedFilename()), extension);
    const filename = path.join(output, `sample-export${extension}`);
    await download.saveAs(filename);
    return readFile(filename);
  }
  const xml = await exportFile('MusicXML', '.musicxml');
  const xmlScore = notationIn(xml);
  assert.match(xml.toString('utf8'), /First Light/);
  const midi = await exportFile('MIDI', '.mid');
  assert.equal(midi.subarray(0, 4).toString(), 'MThd');
  assert.equal(midi.readUInt32BE(4), 6);
  assert.equal(midi.subarray(14, 18).toString(), 'MTrk');
  assert.ok(midi.readUInt16BE(10) >= 2 && midi.length >= 100, 'MIDI must contain score tracks');
  const wav = await exportFile('WAV', '.wav');
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString(), 'WAVE');
  assert.equal(wav.readUInt16LE(22), 2);
  assert.equal(wav.readUInt32LE(24), 44_100);
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  let energy = 0;
  for (let i = 44; i + 1 < wav.length; i += 2) energy += (wav.readInt16LE(i) / 32768) ** 2;
  const rms = Math.sqrt(energy / ((wav.length - 44) / 2));
  assert.ok(rms > 0.001, 'WAV export must contain non-silent audio');
  return {
    samples: samples.size,
    xmlBytes: xml.length,
    xmlScore,
    midiBytes: midi.length,
    wavBytes: wav.length,
    wavRms: rms,
  };
}

async function recognize(page, engine, filename) {
  const controller = new AbortController();
  const seen = observeEngine(engine.pid, engine.launcher, controller.signal).then(
    (observed) => ({ observed }),
    (error) => ({ error }),
  );
  try {
    await page.getByLabel('Import score file').setInputFiles(path.join(root, 'public/samples', filename));
    await expect
      .poll(
        async () => {
          const { jobs } = await getJSON(page, '/api/jobs');
          return jobs.find((job) => job.originalName === filename)?.status;
        },
        { timeout: recognitionTimeout, intervals: [250, 500, 1000] },
      )
      .toMatch(/^(done|error)$/);
    const { jobs } = await getJSON(page, '/api/jobs');
    const job = jobs.find((job) => job.originalName === filename);
    assert.equal(job.status, 'done', `${filename}: ${JSON.stringify(job)}`);
    await expect(page.locator('.score-source')).toHaveText(`Local scan · ${filename}`);
    await expect(page.locator('.score-render-host svg').first()).toBeVisible();
    const { data } = await getBytes(page, job.resultUrl);
    controller.abort();
    const child = await seen;
    if (child.error) throw child.error;
    assert.equal(
      child.observed,
      true,
      `No bundled recognition process with -export observed for ${filename}: ${engine.launcher}`,
    );
    return { id: job.id, ...notationIn(data) };
  } finally {
    controller.abort();
    await seen;
  }
}

async function verifySource(page) {
  const source = await getBytes(page, '/api/source');
  assert.match(source.disposition ?? '', /attachment.*scorecraft-source\.zip/i);
  const archive = unzipSync(source.data, {
    filter: ({ name }) => ['scorecraft/LICENSE', 'scorecraft/package.json', 'scorecraft/src/App.tsx'].includes(name),
  });
  assert.match(strFromU8(archive['scorecraft/LICENSE']), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  const { name, version } = JSON.parse(strFromU8(archive['scorecraft/package.json']));
  assert.equal(name, 'scorecraft');
  assert.ok(archive['scorecraft/src/App.tsx'].length > 1000);
  return version;
}

async function saveFailure(output, profile, executable, messages, error) {
  const files = await readdir(path.join(profile, 'state/jobs'), { recursive: true }).catch(() => []);
  for (const file of files) {
    if (!/^(?:[\da-f-]{36}[/\\])(?:.*[/\\])?(?:job\.json|[^/\\]+\.log)$/i.test(file)) continue;
    const target = path.join(profile, 'state/jobs', file);
    const info = await stat(target).catch(() => null);
    if (!info?.isFile() || info.size > 1024 * 1024) continue;
    messages.push(`--- ${file} ---`, await readFile(target, 'utf8'));
  }
  const safe = [error.stack ?? String(error), ...messages]
    .join('\n')
    .replaceAll(profile, '<smoke profile>')
    .replaceAll(path.dirname(executable), '<installed executable directory>')
    .replaceAll(process.env.HOME || process.env.USERPROFILE || profile, '<home>');
  await writeFile(path.join(output, 'failure.log'), safe);
}

async function run(executable, output, profile) {
  const messages = [];
  let app;
  let appPid;
  async function close() {
    if (!app) return;
    const pid = appPid ?? app.process().pid;
    let timeout;
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('ScoreCraft failed to quit after 20 seconds')), 20_000);
        }),
      ]);
    } catch (error) {
      if (pid) {
        if (win) {
          await exec(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
            windowsHide: true,
            timeout: 10_000,
          }).catch(() => {});
        } else {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // It may have exited after the deadline.
          }
        }
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      app = undefined;
      appPid = undefined;
    }
  }
  async function launch() {
    app = await electron.launch({
      executablePath: executable,
      args: ['--lang=en-US'],
      cwd: profile,
      env: cleanEnvironment(profile),
      acceptDownloads: true,
      chromiumSandbox: true,
      timeout: startupTimeout,
    });
    for (const stream of [app.process().stdout, app.process().stderr]) {
      stream?.on('data', (chunk) => {
        messages.push(chunk.toString());
        if (messages.length > 200) messages.shift();
      });
    }
    const engine = await installedFiles(app, executable, profile);
    appPid = engine.pid;
    const page = await app.firstWindow({ timeout: startupTimeout });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (/^https?:/i.test(request.url())) errors.push(`Non-bundled HTTP request: ${request.url()}`);
    });
    await expect(page).toHaveURL(appUrl, { timeout: startupTimeout });
    // Import is available on both a first visit and a returning musician's stand.
    await expect(page.getByRole('button', { name: 'Import score', exact: true })).toBeVisible({
      timeout: startupTimeout,
    });
    return { engine, page, errors };
  }

  try {
    const first = await launch();
    const { page, engine } = first;
    const health = await getJSON(page, '/api/health');
    assert.equal(health.ok, true);
    assert.equal(health.engine.name, 'Audiveris');
    assert.equal(health.engine.available, true, health.engine.detail);
    assert.deepEqual((await getJSON(page, '/api/jobs')).jobs, []);
    assert.deepEqual((await getJSON(page, '/api/library')).documents, []);
    const sourceVersion = await verifySource(page);
    assert.equal(sourceVersion, engine.version, 'source offer must match the installed app version');
    const audio = await verifyPlayback(page, output);
    const scans = {};
    for (const filename of ['first-light.pdf', 'first-light.png']) {
      scans[filename] = await recognize(page, engine, filename);
      console.log(filename, scans[filename]);
    }
    assert.notEqual(scans['first-light.pdf'].id, scans['first-light.png'].id);
    const savedId = scans['first-light.png'].id;
    const title = 'Desktop smoke · restored PNG';
    await page.locator('details.score-options > summary').click();
    await page.getByRole('button', { name: 'Edit score title', exact: true }).click();
    await page.getByLabel('Score title', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Save title and composer', exact: true }).click();
    await expect
      .poll(async () => (await getJSON(page, '/api/library')).documents.find((doc) => doc.jobId === savedId)?.title)
      .toBe(title);
    assert.deepEqual(first.errors, []);
    await close();

    const second = await launch();
    const { jobs } = await getJSON(second.page, '/api/jobs');
    for (const { id } of Object.values(scans)) assert.ok(jobs.some((job) => job.id === id && job.status === 'done'));
    await second.page.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
    await expect(second.page.locator('.score-heading h2')).toHaveText(title);
    await second.page.locator('details.score-options > summary').click();
    await expect(second.page.locator('.score-source')).toHaveText('Local scan · first-light.png');
    await expect(second.page.locator('.score-render-host svg').first()).toBeVisible();
    assert.deepEqual(second.errors, []);
    await second.page.screenshot({ path: path.join(output, 'restored-score.png') });
    const result = {
      audiveris: health.engine.version,
      java: engine.java,
      launcher: engine.launcher,
      javaRuntime: engine.javaRuntime,
      sourceVersion,
      audio,
      scans,
      reopened: title,
    };
    await close();
    await writeFile(path.join(output, 'summary.json'), `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    await app
      ?.windows()[0]
      ?.screenshot({ path: path.join(output, 'failure.png'), timeout: 5000 })
      .catch(() => {});
    await saveFailure(output, profile, executable, messages, error).catch(console.error);
    await close().catch(console.error);
    throw error;
  }
}

const binary = process.argv[2] ?? installedPaths[process.platform];
if (!binary || !Object.hasOwn(installedPaths, process.platform) || process.argv.length > 4) {
  throw new Error(
    'Usage: node scripts/desktop/smoke.mjs [packaged-executable] [evidence-directory] (macOS, Windows or Linux)',
  );
}
const executable = await realpath(path.resolve(process.argv[2] ? process.cwd() : root, binary));
await access(executable);
const scratch = await realpath(await mkdtemp(path.join(tmpdir(), 'scorecraft-desktop-smoke-')));
try {
  const output = process.argv[3] ? path.resolve(process.argv[3]) : path.join(scratch, 'evidence');
  const profile = path.join(scratch, win ? '乐谱 Test' : 'ScoreCraft Test');
  await mkdir(profile);
  await mkdir(output, { recursive: true });
  await run(executable, output, profile);
} finally {
  // `scratch` is the absolute, canonical directory returned by mkdtemp above.
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}
