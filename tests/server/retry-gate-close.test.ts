import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { zipSync, strToU8 } from 'fflate';
import { createApp, type Job, type AppOptions } from '../../server/app.js';
import type { RecognitionEngine } from '../../server/engine.js';

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function form(bytes = PNG, name = 'score.png') {
  const data = new FormData();
  data.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), name);
  return data;
}

function deferred() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

function makeArchive(pages = 3) {
  const sheets = Array.from(
    { length: pages },
    (_, i) => `<sheet number="${i + 1}"><steps>LOAD PAGE</steps></sheet>`,
  ).join('');
  return zipSync({ 'book.xml': strToU8(`<book>${sheets}</book>`) });
}

async function writeJobSeed(
  dataDir: string,
  id: string,
  meta: Partial<Job> = {},
  pdfBytes = Buffer.from('%PDF-original-test'),
  archiveBytes = makeArchive(3),
) {
  const dir = path.join(dataDir, id);
  await mkdir(path.join(dir, 'output'), { recursive: true });
  await writeFile(path.join(dir, 'input.pdf'), pdfBytes);
  await writeFile(path.join(dir, 'output/input.omr'), archiveBytes);
  const fullMeta: Job = {
    id,
    status: 'error',
    createdAt: new Date().toISOString(),
    originalName: 'source.pdf',
    inputBytes: pdfBytes.length,
    inputExtension: '.pdf',
    ...meta,
  };
  await writeFile(path.join(dir, 'job.json'), JSON.stringify(fullMeta, null, 2));
}

async function settle(base: string, id: string) {
  for (let i = 0; i < 100; i++) {
    const job = await fetch(`${base}/api/jobs/${id}`).then((r) => r.json());
    if (job.status === 'done' || job.status === 'error') return job;
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Job did not settle');
}

async function createServerFixture(options: Partial<AppOptions> = {}, seedFn?: (dataDir: string) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-gate-close-'));
  const dataDir = path.join(root, '.data/jobs');
  await mkdir(dataDir, { recursive: true });
  if (seedFn) {
    await seedFn(dataDir);
  }
  const engine: RecognitionEngine = options.engine ?? {
    health: async () => ({ available: true, name: 'Audiveris' }),
    recognize: async (_input, output) => {
      await mkdir(output, { recursive: true });
      const file = path.join(output, 'score.musicxml');
      await writeFile(file, '<score-partwise/>');
      return { file, warnings: [] };
    },
  };
  const instance = await createApp({ root, dataDir, engine, ...options });
  const server = instance.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  return {
    root,
    dataDir,
    base,
    instance,
    engine,
    async close() {
      instance.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-gate-close-')));
      for (let i = 0; i < 50; i++) {
        try {
          await rm(root, { recursive: true, force: true });
          break;
        } catch (e) {
          if (i === 49) throw e;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
    },
  };
}

test('recognize: closing during health check returns 503 and cleans up directory', async () => {
  const gate = deferred();
  const f = await createServerFixture({
    _testHooks: {
      onHealth: async () => {
        await gate.wait;
      },
    },
  });
  try {
    const uploadPromise = fetch(`${f.base}/api/recognize`, { method: 'POST', body: form() });
    f.instance.close();
    gate.release();
    const response = await uploadPromise;
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.message, 'The service is shutting down.');
    const entries = await readdir(f.dataDir);
    assert.deepEqual(entries, []);
  } finally {
    gate.release();
    await f.close();
  }
});

test('recognize: closing during upload returns 503 and cleans up directory', async () => {
  const gate = deferred();
  const f = await createServerFixture({
    _testHooks: {
      onUpload: async () => {
        await gate.wait;
      },
    },
  });
  try {
    const uploadPromise = fetch(`${f.base}/api/recognize`, { method: 'POST', body: form() });
    f.instance.close();
    gate.release();
    const response = await uploadPromise;
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.message, 'The service is shutting down.');
    const entries = await readdir(f.dataDir);
    assert.deepEqual(entries, []);
  } finally {
    gate.release();
    await f.close();
  }
});

test('recognize: closing during persist returns 503 and cleans up directory without enqueueing', async () => {
  const gate = deferred();
  let persistCount = 0;
  const f = await createServerFixture({
    _testHooks: {
      onPersist: async () => {
        persistCount++;
        await gate.wait;
      },
    },
  });
  try {
    const uploadPromise = fetch(`${f.base}/api/recognize`, { method: 'POST', body: form() });
    for (let i = 0; i < 50 && persistCount === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(persistCount, 1);
    f.instance.close();
    gate.release();
    const response = await uploadPromise;
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.message, 'The service is shutting down.');
    const entries = await readdir(f.dataDir);
    assert.deepEqual(entries, []);
    assert.equal(f.instance.idle(), true);
  } finally {
    gate.release();
    await f.close();
  }
});

test('retry: closing during persist returns 503, cleans up new directory and keeps original', async () => {
  const gate = deferred();
  const sourceId = '11111111-2222-4333-8444-555555555555';
  let persistCount = 0;
  const f = await createServerFixture(
    {
      _testHooks: {
        onPersist: async () => {
          persistCount++;
          await gate.wait;
        },
      },
    },
    async (dataDir) => {
      await writeJobSeed(dataDir, sourceId);
    },
  );
  try {
    const retryPromise = fetch(`${f.base}/api/jobs/${sourceId}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skipFirstPage: true }),
    });
    for (let i = 0; i < 50 && persistCount === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(persistCount, 1);
    f.instance.close();
    gate.release();
    const response = await retryPromise;
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.message, 'The service is shutting down.');
    const entries = await readdir(f.dataDir);
    assert.deepEqual(entries, [sourceId]);
  } finally {
    gate.release();
    await f.close();
  }
});

test('retry: oversized PDF (> maxUploadBytes) returns 400 and releases its queue slot', async () => {
  const id = 'dddddddd-4444-4444-8444-444444444444';
  const validId = 'eeeeeeee-5555-4555-8555-555555555555';
  const bigPdf = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(100)]);
  const f = await createServerFixture(
    {
      maxUploadBytes: 50,
      maxPendingJobs: 1,
    },
    async (dataDir) => {
      await writeJobSeed(dataDir, id, {}, bigPdf);
      await writeJobSeed(dataDir, validId, {}, Buffer.from('%PDF-small'));
    },
  );
  try {
    const resBig = await fetch(`${f.base}/api/jobs/${id}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skipFirstPage: true }),
    });
    assert.equal(resBig.status, 400);
    const bodyBig = await resBig.json();
    assert.match(bodyBig.message, /skipping the cover requires a valid multipage PDF/i);

    const resValid = await fetch(`${f.base}/api/jobs/${validId}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skipFirstPage: true }),
    });
    assert.equal(resValid.status, 202);
    const bodyValid = await resValid.json();
    await settle(f.base, bodyValid.id);
  } finally {
    await f.close();
  }
});

test('retry: corrupt/missing archive returns 400 and releases its queue slot', async () => {
  const corruptId = 'ffffffff-6666-4666-8666-666666666666';
  const validId = '00000000-7777-4777-8777-777777777777';
  const f = await createServerFixture(
    {
      maxPendingJobs: 1,
    },
    async (dataDir) => {
      await writeJobSeed(dataDir, corruptId, {}, Buffer.from('%PDF-test'), Buffer.from('corrupt not zip'));
      await writeJobSeed(dataDir, validId);
    },
  );
  try {
    const resCorrupt = await fetch(`${f.base}/api/jobs/${corruptId}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skipFirstPage: true }),
    });
    assert.equal(resCorrupt.status, 400);
    assert.match((await resCorrupt.json()).message, /cannot safely read the page count from the recognition archive/i);

    const resValid = await fetch(`${f.base}/api/jobs/${validId}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skipFirstPage: true }),
    });
    assert.equal(resValid.status, 202);
    const bodyValid = await resValid.json();
    await settle(f.base, bodyValid.id);
  } finally {
    await f.close();
  }
});
