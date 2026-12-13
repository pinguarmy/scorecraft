import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { createApp } from '../../server/app.js';
import type { RecognitionEngine } from '../../server/engine.js';
import { message } from '../../server/messages.js';
// @ts-expect-error The protocol bridge is a separately bundled JavaScript module.
import { createProtocolHandler } from '../../desktop/runtime-protocol.mjs';

const oldId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const en = { 'Accept-Language': 'en' };
const zh = { 'Accept-Language': 'zh-CN' };

async function fixture(t: TestContext, engine: RecognitionEngine, token?: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-locales-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = path.join(root, '.data/jobs');
  await mkdir(path.join(data, oldId), { recursive: true });
  await writeFile(
    path.join(data, oldId, 'job.json'),
    JSON.stringify({
      id: oldId,
      status: 'error',
      createdAt: new Date().toISOString(),
      message: 'The uploaded file is missing. Import it again.',
      warnings: [message('manualSkip', 3)],
    }),
  );
  const instance = await createApp({ root, engine, desktopProxyToken: token });
  const server = instance.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    instance.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await instance.workerStopped();
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { port: address.port, base: `http://127.0.0.1:${address.port}`, data, instance };
}

test('the same running, completed and restored job can be read in two languages', async (t) => {
  let announce!: () => void, finish!: () => void;
  const started = new Promise<void>((resolve) => (announce = resolve));
  const release = new Promise<void>((resolve) => (finish = resolve));
  const engine: RecognitionEngine = {
    health: async () => ({ name: 'Audiveris', available: true }),
    recognize: async (_input, output) => {
      announce();
      await release;
      await mkdir(output);
      const file = path.join(output, 'score.xml');
      await writeFile(file, '<score-partwise/>');
      return { file, warnings: [message('proofread')] };
    },
  };
  const { base, data, instance } = await fixture(t, engine);
  const invalid = new FormData();
  invalid.set('attachment', new Blob(['%PDF-fixture']), 'scan.pdf');
  const rejected = await fetch(`${base}/api/recognize`, { method: 'POST', headers: zh, body: invalid });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).message, /上传字段名为 file/);
  const form = new FormData();
  form.set('file', new Blob(['%PDF-fixture'], { type: 'application/pdf' }), '五线谱.pdf');
  const upload = await fetch(`${base}/api/recognize`, { method: 'POST', headers: zh, body: form });
  assert.equal(upload.status, 202);
  const { id } = await upload.json();
  const get = (id: string, headers: typeof zh) => fetch(`${base}/api/jobs/${id}`, { headers }).then((r) => r.json());
  try {
    await started;
    const [runningEn, runningZh] = await Promise.all([get(id, en), get(id, zh)]);
    assert.match(runningEn.message, /Audiveris is reading/);
    assert.match(runningZh.message, /正在本机识别/);
  } finally {
    finish();
  }
  await instance.workerStopped();
  const [endedEn, endedZh, oldEn, oldZh] = await Promise.all([
    get(id, en),
    get(id, zh),
    get(oldId, en),
    get(oldId, zh),
  ]);
  assert.equal(endedZh.originalName, '五线谱.pdf');
  assert.equal(endedEn.originalName, endedZh.originalName);
  assert.equal(endedEn.status, 'done');
  assert.match(endedEn.message, /Recognition complete/);
  assert.equal(endedZh.message, '识别完成，请对照原谱校对。');
  assert.match(endedEn.warnings[0], /Music recognition can misread/);
  assert.match(endedZh.warnings[0], /光学识谱可能误读/);
  const persisted = JSON.parse(await readFile(path.join(data, id, 'job.json'), 'utf8'));
  assert.equal(persisted.message, endedEn.message, 'upload language does not change the worker language');
  assert.equal(oldEn.originalName, 'Archived scan');
  assert.equal(oldZh.originalName, '历史扫描');
  assert.equal(oldEn.message, 'The uploaded file is missing. Import it again.');
  assert.equal(oldZh.message, '上传文件丢失。请重新导入。');
  assert.match(oldEn.warnings[0], /pages 2–3 were processed/);
  assert.match(oldZh.warnings[0], /第 2–3 页/);
  const persistedOld = JSON.parse(await readFile(path.join(data, oldId, 'job.json'), 'utf8'));
  assert.equal(persistedOld.message, oldEn.message, 'reading a job in Chinese must not rewrite it');
});

test('desktop requests negotiate API errors and engine health without translating user data', async (t) => {
  const token = 'local-bridge';
  const detail = 'The bundled recognition engine is incomplete. Please reinstall ScoreCraft.';
  const { port } = await fixture(
    t,
    {
      health: async () => ({ name: 'Audiveris', available: false, detail }),
      recognize: async () => {
        throw new Error('not used');
      },
    },
    token,
  );
  const handle = createProtocolHandler({ port, token });
  const send = (route: string, init?: RequestInit): Promise<Response> =>
    handle(new Request(`scorecraft://app/api${route}`, init));

  const [defaultError, zhError, unsupported] = await Promise.all([
    send('/missing'),
    send('/missing', { headers: { 'Accept-Language': 'fr, zh-Hans;q=0.9, en;q=0.5' } }),
    send('/missing', { headers: { 'Accept-Language': 'zh-Hant-TW' } }),
  ]);
  assert.equal(defaultError.status, 404);
  assert.equal((await defaultError.json()).message, 'API endpoint not found.');
  assert.equal((await zhError.json()).message, '接口不存在。');
  assert.equal((await unsupported.json()).message, 'API endpoint not found.');
  const healthEn = await send('/health', { headers: en }).then((r) => r.json());
  const healthZh = await send('/health', { headers: zh }).then((r) => r.json());
  assert.equal(healthEn.engine.detail, detail);
  assert.equal(healthZh.engine.detail, '内置识谱组件不完整。请重新安装 ScoreCraft。');
  const unavailable = await send('/recognize', { method: 'POST', headers: zh });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).message, healthZh.engine.detail);
  const id = `sha256:${'a'.repeat(64)}`;
  const route = `/library/${encodeURIComponent(id)}`;
  const title = '识别完成，请对照原谱校对。';
  const xml = '<score-partwise><work><work-title>青花瓷</work-title></work></score-partwise>';
  const saved = await send(route, {
    method: 'PUT',
    headers: { ...zh, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, title, composer: '周杰伦', opened: 1, xml }),
  });
  assert.equal(saved.status, 200);
  const english = await send(route, { headers: en }).then((r) => r.json());
  assert.equal(english.title, title);
  assert.equal(english.composer, '周杰伦');
  assert.equal(english.xml, xml);
  const badSave = await send(route, {
    method: 'PUT',
    headers: { ...zh, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, xml: '' }),
  });
  assert.equal(badSave.status, 400);
  assert.equal((await badSave.json()).message, '乐谱 XML 不能为空。');
});
