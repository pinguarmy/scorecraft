import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';
import type { RecognitionEngine } from '../../server/engine.js';

const xml = '<score-partwise/>';
const engine: RecognitionEngine = {
  health: async () => ({ available: true, name: 'Audiveris' }),
  recognize: async (_input, output) => {
    await mkdir(output);
    const file = path.join(output, 'score.musicxml');
    await writeFile(file, xml);
    return { file, warnings: [] };
  },
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

for (const fail of [false, true]) {
  test(`pollers see one final scan state when the last write ${fail ? 'fails' : 'succeeds'}`, async () => {
    const prefix = path.join(os.tmpdir(), 'scorecraft-product-continuity-');
    const root = await mkdtemp(prefix);
    const finalWrite = deferred();
    const release = deferred();
    const instance = await createApp({
      root,
      engine,
      _testHooks: {
        async onPersist(job) {
          if (job.status !== 'done') return;
          finalWrite.resolve();
          await release.promise;
          if (fail) throw new Error('Simulated final job write failure');
        },
      },
    });
    const server = instance.app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;

    try {
      const form = new FormData();
      form.set('file', new Blob(['%PDF-test'], { type: 'application/pdf' }), 'study.pdf');
      const submitted = await fetch(`${base}/api/recognize`, { method: 'POST', body: form });
      assert.equal(submitted.status, 202);
      const { id } = await submitted.json();
      const url = `${base}/api/jobs/${id}`;
      const metadataPath = path.join(root, '.data/jobs', id, 'job.json');

      await finalWrite.promise;
      const running = await fetch(url).then((response) => response.json());
      assert.equal(JSON.parse(await readFile(metadataPath, 'utf8')).status, 'running');
      assert.equal(running.status, 'running', 'polling must wait for the terminal write');
      assert.equal(running.resultUrl, undefined);
      assert.equal((await fetch(`${url}/score`)).status, 409);
      assert.equal((await fetch(url, { method: 'DELETE' })).status, 409);

      release.resolve();
      await instance.workerStopped();
      const finished = await fetch(url).then((response) => response.json());
      const score = await fetch(`${url}/score`);
      if (fail) {
        assert.equal(finished.status, 'error');
        assert.equal(finished.resultUrl, undefined);
        assert.match(finished.message, /could not save the job status/i);
        assert.equal(score.status, 409);
      } else {
        assert.equal(JSON.parse(await readFile(metadataPath, 'utf8')).status, 'done');
        assert.equal(finished.status, 'done');
        assert.equal(finished.resultUrl, `/api/jobs/${id}/score`);
        assert.equal(score.status, 200);
        assert.equal(await score.text(), xml);
      }
    } finally {
      release.resolve();
      instance.close();
      await instance.workerStopped();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      assert(root.startsWith(prefix));
      await rm(root, { recursive: true, force: true });
    }
  });
}
