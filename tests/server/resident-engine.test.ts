import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAudiverisEngine } from '../../server/engine';
import { RESOLUTION_CONSTANT, ResidentAudiveris, SERVICE_CLASS } from '../../server/resident-engine';

// Stands in for Audiveris. Started with ScoreCraftService as its main class it serves requests from
// standard input like the patched Audiveris; otherwise it does one separate run. Every start and
// request is written to the log file named by FAKE_LOG.
const fake = `
const fs = require('node:fs');
const path = require('node:path');
const log = (line) => fs.appendFileSync(process.env.FAKE_LOG, line + '\\n');
const recognize = (args) => {
  const output = args[args.indexOf('-output') + 1];
  if (args.at(-1).includes('broken')) return 1;
  fs.writeFileSync(path.join(output, 'score.musicxml'), '<score-partwise/>');
  return 0;
};
const [mode, ...rest] = process.argv.slice(2);
if (mode === '${SERVICE_CLASS}') {
  log('start');
  if (process.env.FAKE_NO_SERVICE) process.exit(1);
  console.log('@@scorecraft-ready');
  let buffer = '';
  process.stdin.on('data', (data) => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf('\\n')) >= 0) {
      const [id, ...args] = buffer.slice(0, end).split('\\t');
      buffer = buffer.slice(end + 1);
      log('request ' + args.at(-1));
      if (args.at(-1).includes('slow')) continue;
      console.log('working');
      console.log('@@scorecraft-done ' + id + ' ' + recognize(args));
    }
  });
  process.stdin.on('end', () => process.exit(0));
} else {
  log('once ' + rest.at(-1));
  process.exit(recognize(rest));
}
`;

async function setup(t: test.TestContext, env: Record<string, string> = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-resident-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, 'fake-audiveris.cjs');
  await writeFile(script, fake);
  const logFile = path.join(root, 'calls.log');
  const engine = createAudiverisEngine({
    root,
    bin: process.execPath,
    argsPrefix: [script, 'Audiveris'],
    env: { ...process.env, FAKE_LOG: logFile, ...env },
  });
  const calls = async () => (await readFile(logFile, 'utf8').catch(() => '')).trim().split('\n');
  const recognize = async (name: string) => {
    const output = path.join(root, `${name}-output`);
    await mkdir(output);
    return engine.recognize(path.join(root, name), output);
  };
  return { root, script, logFile, engine, calls, recognize };
}

test('one loaded Audiveris recognizes one file after another', async (t) => {
  const { root, calls, recognize } = await setup(t);
  for (const name of ['first.pdf', 'second.pdf']) {
    const result = await recognize(name);
    assert.match(result.file, /score\.musicxml$/);
  }
  assert.deepEqual(await calls(), [
    'start',
    `request ${path.join(root, 'first.pdf')}`,
    `request ${path.join(root, 'second.pdf')}`,
  ]);
});

test('a file name the service cannot take on one line runs separately', async (t) => {
  const { calls, recognize } = await setup(t);
  await recognize('tab\tname.pdf');
  assert.deepEqual(
    (await calls()).map((line) => line.split(' ')[0]),
    ['once'],
  );
});

test('Audiveris without the service patch still recognizes, separately', async (t) => {
  const { calls, recognize } = await setup(t, { FAKE_NO_SERVICE: '1' });
  await recognize('first.pdf');
  await recognize('second.pdf');
  // The failed start is not retried for every file.
  assert.deepEqual(
    (await calls()).map((line) => line.split(' ')[0]),
    ['start', 'once', 'once'],
  );
});

test('a failed recognition reports its status and the next one gets a fresh service', async (t) => {
  const { calls, recognize } = await setup(t);
  await assert.rejects(recognize('broken.pdf'));
  await recognize('fine.pdf');
  assert.deepEqual(
    (await calls()).map((line) => line.split(' ')[0]),
    ['start', 'request', 'start', 'request'],
  );
});

test('a recognition that runs too long stops the service', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-resident-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, 'fake-audiveris.cjs');
  await writeFile(script, fake);
  const logFile = path.join(root, 'calls.log');
  const service = new ResidentAudiveris({
    command: process.execPath,
    args: [script, SERVICE_CLASS],
    cwd: root,
    env: { ...process.env, FAKE_LOG: logFile },
  });
  t.after(() => service.close());
  const output = path.join(root, 'out');
  await mkdir(output);
  await assert.rejects(service.run(['-output', output, '--', 'slow.pdf'], 300), /timed out/);
  const result = await service.run(['-output', output, '--', 'fine.pdf'], 5_000);
  assert.equal(result?.code, 0);
  assert.match(result!.output, /working/);
  assert.deepEqual((await readFile(logFile, 'utf8')).trim().split('\n'), [
    'start',
    'request slow.pdf',
    'start',
    'request fine.pdf',
  ]);
  // Requests whose constants differ from the service's are left to a separate run, except the
  // PDF resolution, which the service sets for each request.
  assert.equal(await service.run(['-constant', 'a=b', '--', 'fine.pdf'], 5_000), undefined);
  const sharper = await service.run(
    ['-constant', `${RESOLUTION_CONSTANT}=400`, '-output', output, '--', 'fine.pdf'],
    5_000,
  );
  assert.equal(sharper?.code, 0);
});
