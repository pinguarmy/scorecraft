import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';
import { createAudiverisEngine, runProcess } from '../../server/engine.js';
// @ts-expect-error The desktop entry is bundled separately from the TypeScript server.
import { createProtocolHandler } from '../../desktop/runtime-protocol.mjs';
// @ts-expect-error The desktop entry is bundled separately from the TypeScript server.
import { readBundledEngine } from '../../desktop/engine-launch.mjs';

const disabledEngine = {
  health: async () => ({ available: false, name: 'Audiveris' as const }),
  recognize: async () => {
    throw new Error('unused');
  },
};

test('desktop protocol authenticates the loopback bridge and keeps writable state separate from resources', async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-desktop-test-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const root = path.join(fixture, 'resources');
  const storageRoot = path.join(fixture, 'state');
  await mkdir(path.join(root, '.data'), { recursive: true });
  await mkdir(storageRoot);
  await writeFile(path.join(root, '.data', 'source.zip'), Buffer.from([0, 1, 2, 3, 4, 5]));
  await writeFile(path.join(root, 'LICENSE'), 'packaged license');
  const token = 'private-bridge-token';
  const instance = await createApp({ root, storageRoot, engine: disabledEngine, desktopProxyToken: token });
  const server = instance.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  try {
    const directly = await fetch(`http://127.0.0.1:${address.port}/api/source`);
    assert.equal(directly.status, 403);
    const handle = createProtocolHandler({ port: address.port, token });
    const send = (route: string, options: RequestInit = {}) => handle(new Request(`scorecraft://app${route}`, options));
    const rejected = await send('/api/library', { headers: { Origin: 'https://elsewhere.invalid' } });
    assert.equal(rejected.status, 403);
    const download = await send('/api/source', { headers: { Range: 'bytes=2-3' } });
    assert.equal(download.status, 206);
    assert.match(download.headers.get('content-disposition') ?? '', /scorecraft-source\.zip/);
    assert.equal(download.headers.get('content-range'), 'bytes 2-3/6');
    assert.deepEqual(new Uint8Array(await download.arrayBuffer()), new Uint8Array([2, 3]));
    const license = await send('/api/license');
    assert.equal(await license.text(), 'packaged license');

    const id = `sha256:${'a'.repeat(64)}`;
    const save = await send(`/api/library/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: 'scorecraft://app' },
      body: JSON.stringify({ id, title: 'Desktop study', opened: 1, xml: '<score-partwise/>' }),
    });
    assert.equal(save.status, 200);
    const list = await send('/api/library');
    assert.equal((await list.json()).documents[0].title, 'Desktop study');
    assert.deepEqual(await readdir(path.join(root, '.data')), ['source.zip']);
    assert.equal((await readdir(path.join(storageRoot, '.data', 'library'))).length, 1);
  } finally {
    instance.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  const linked = path.join(storageRoot, 'linked');
  await symlink(root, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createApp({ root, storageRoot, dataDir: linked, engine: disabledEngine }), /symbolic links/i);
  await assert.rejects(
    createApp({ root, storageRoot, dataDir: path.join(root, 'jobs'), engine: disabledEngine }),
    /inside the project directory/,
  );
});

test('engine forwards the exact trusted argument prefix and environment to all probes and recognition', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-engine-prefix-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, 'engine.cjs');
  await writeFile(
    script,
    `
    const fs = require('node:fs');
    const path = require('node:path');
    const [, , prefix, ...args] = process.argv;
    if (prefix !== 'trusted flags; literal' || process.env.TEST_CHILD_ENV !== 'private' || process.env.AUDIVERIS_BIN ||
        process.env.JAVA_TOOL_OPTIONS !== '-Djava.awt.headless=true') process.exit(4);
    fs.appendFileSync('invocations', args.join(' ') + '\\n');
    if (args[0] === '-help') console.log('Audiveris help');
    else if (args[0] === '-version') console.log('Audiveris Version: 5.11.0');
    else if (args.length === 1) console.log('Installed OCR languages: eng');
    else fs.writeFileSync(path.join(args[args.indexOf('-output') + 1], 'study.musicxml'), '<score-partwise/>');
  `,
  );
  const engine = createAudiverisEngine({
    root,
    bin: process.execPath,
    argsPrefix: [script, 'trusted flags; literal'],
    env: { TEST_CHILD_ENV: 'private', SystemRoot: process.env.SystemRoot },
  });
  assert.equal((await engine.health()).version, '5.11.0');
  const result = await engine.recognize(path.join(root, 'study & literal.pdf'), path.join(root, 'output'));
  assert.equal(await readFile(result.file, 'utf8'), '<score-partwise/>');
  // The three checks run side by side, in any order, before the recognition.
  const invocations = (await readFile(path.join(root, 'invocations'), 'utf8')).trimEnd().split('\n');
  assert.deepEqual(invocations.slice(0, 3).sort(), ['-batch', '-help', '-version']);
  assert.match(invocations[3], /^-batch .*study & literal\.pdf$/);
  assert.equal(invocations.length, 4);
});

test('Windows runtime requires the fixed bundled launcher and keeps the verified vendor JVM path distinct', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-win-launcher-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ['java/bin/java.exe', 'bin/scorecraft-omr.exe', 'app/audiveris.jar', 'tessdata/eng.traineddata']) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'fixture');
  }
  const manifest = { java: 'java/bin/java.exe', classpath: ['app/audiveris.jar'] };
  for (const launcher of [undefined, 'java/bin/java.exe', '../scorecraft-omr.exe']) {
    await writeFile(path.join(root, 'engine.json'), JSON.stringify({ ...manifest, launcher }));
    assert.throws(() => readBundledEngine(root, 'win32'), /incomplete or does not match this platform/i);
  }
  await writeFile(path.join(root, 'engine.json'), JSON.stringify({ ...manifest, launcher: 'bin/scorecraft-omr.exe' }));
  const engine = readBundledEngine(root, 'win32');
  assert.equal(engine.java, path.join(root, 'java/bin/java.exe'));
  assert.equal(engine.bin, path.join(root, 'bin/scorecraft-omr.exe'));
});

test('failed bundled probes report the step and category without revealing subprocess output', async () => {
  const failures: unknown[] = [];
  const engine = createAudiverisEngine({
    root: process.cwd(),
    bin: process.execPath,
    argsPrefix: ['-e', 'console.error("Could not find java.dll in PRIVATE_PATH"); process.exit(1)', '--'],
    onProbeFailure: (diagnostic) => failures.push(diagnostic),
  });
  const result = await engine.health();
  assert.equal(result.available, false);
  assert.doesNotMatch(result.detail ?? '', /PRIVATE_PATH/);
  assert.deepEqual(failures, [{ stage: '-help', exitCode: 1, categories: ['java-home'] }]);
});

test('desktop cancellation rejects a live child without waiting for the normal recognition timeout', async () => {
  const abort = new AbortController();
  const request = runProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    cwd: process.cwd(),
    timeoutMs: 60_000,
    signal: abort.signal,
  });
  abort.abort();
  await assert.rejects(request, /recognition stopped because the app closed/i);
});
