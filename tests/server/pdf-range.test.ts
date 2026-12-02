import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../../server/app';
import {
  createAudiverisEngine,
  runProcess,
  type RecognitionEngine,
  type RecognitionSelection,
} from '../../server/engine';

// Compose an invented publication around the repository's own CC0 score. A third score page
// outside the requested range makes it possible to catch an export that ignored the end page.
async function mixedPdf() {
  const score = await PDFDocument.load(await readFile('public/samples/first-light.pdf'));
  const pdf = await PDFDocument.create();
  const text = (label: string) => pdf.addPage([841.92, 594.96]).drawText(label, { x: 90, y: 450, size: 32 });
  text('Synthetic publication: cover');
  text('Publication notes: no music on this page');
  for (let i = 0; i < 3; i++) {
    const [page] = await pdf.copyPages(score, [0]);
    pdf.addPage(page);
  }
  text('Back matter: end of the publication');
  return Buffer.from(await pdf.save());
}

async function withApp(
  root: string,
  engine: RecognitionEngine,
  run: (fixture: ReturnType<typeof urls>) => Promise<void>,
) {
  const app = await createApp({ root, engine });
  const server = app.app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    await run(urls(`http://127.0.0.1:${address.port}`));
  } finally {
    app.close();
    await app.workerStopped();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function urls(base: string) {
  const job = (id: string) => `${base}/api/jobs/${id}`;
  return {
    job,
    async upload(bytes: Buffer, name: string, type = 'application/pdf') {
      const file = new FormData();
      file.set('file', new Blob([new Uint8Array(bytes)], { type }), name);
      const response = await fetch(`${base}/api/recognize`, { method: 'POST', body: file });
      assert.equal(response.status, 202);
      const { id } = await response.json();
      return id as string;
    },
    retry(id: string, body: string, locale = 'en') {
      return fetch(`${job(id)}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': locale },
        body,
      });
    },
    async settled(id: string, locale = 'en') {
      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline) {
        const snapshot = await fetch(job(id), { headers: { 'Accept-Language': locale } }).then((r) => r.json());
        if (snapshot.status === 'done' || snapshot.status === 'error') return snapshot;
        await delay(50);
      }
      throw new Error('Expected recognition to settle');
    },
  };
}

async function engineLog(root: string, id: string) {
  const output = path.join(root, '.data/jobs', id, 'output');
  const log = (await readdir(output)).find((name) => name.endsWith('.log'));
  assert(log);
  return readFile(path.join(output, log), 'utf8');
}

test('range retry validates the retained PDF without a recognition archive and keeps original and retry separate', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-range-api-'));
  try {
    const bytes = await mixedPdf();
    const calls: RecognitionSelection[] = [];
    let rejectedOnce = false;
    const engine: RecognitionEngine = {
      health: async () => ({ available: true, name: 'Audiveris' }),
      recognize: async (input, output, selection) => {
        if (!selection) throw new Error('Synthetic whole-document recognition failure');
        calls.push(selection);
        assert.deepEqual(await readFile(input), bytes);
        if ('pageRange' in selection && selection.pageRange.start === 4 && !rejectedOnce) {
          rejectedOnce = true;
          throw new Error('Synthetic selected-page recognition failure');
        }
        // Only the subprocess is stubbed: exercise the actual range-to-CLI adapter.
        return createAudiverisEngine({
          root,
          bin: process.execPath,
          argsPrefix: [
            '-e',
            `const fs = require('node:fs'); const args = process.argv.slice(1); const dir = args[args.indexOf('-output') + 1]; fs.writeFileSync(dir + '/score.musicxml', args.join('\\n'));`,
            '--',
          ],
        }).recognize(input, output, selection);
      },
    };
    await withApp(root, engine, async (api) => {
      const id = await api.upload(bytes, 'Synthetic publication.pdf');
      const original = await api.settled(id);
      assert.equal(original.status, 'error');
      assert.equal(original.pageCount, undefined);
      for (const range of [
        { start: '3', end: 4 },
        { start: 3.2, end: 4 },
        { start: 0, end: 4 },
        { start: 4, end: 3 },
        { start: 3 },
        { start: 3, end: null },
        { start: 3, end: 1e30 },
        { start: 3, end: 4, extra: true },
      ]) {
        assert.equal((await api.retry(id, JSON.stringify({ pageRange: range }))).status, 400);
      }
      assert.equal((await api.retry(id, '{"pageRange":{"start":3,"end":1e999}}')).status, 400);
      assert.equal((await api.retry(id, '{"skipFirstPage":true,"pageRange":{"start":3,"end":4}}')).status, 400);
      const bound = await api.retry(id, '{"pageRange":{"start":3,"end":7}}', 'zh-CN');
      assert.equal(bound.status, 400);
      assert.match((await bound.json()).message, /共 6 页.*1 至 6/);
      const malformed = await api.upload(Buffer.from('%PDF-damaged-fixture'), 'Unreadable.pdf');
      await api.settled(malformed);
      const unknown = await api.retry(malformed, '{"pageRange":{"start":1,"end":1}}');
      assert.equal(unknown.status, 400);
      assert.match((await unknown.json()).message, /could not verify the page count/i);
      assert.equal(calls.length, 0);

      const pages34 = '{"pageRange":{"start":3,"end":4}}';
      const response = await api.retry(id, pages34);
      assert.equal(response.status, 202);
      const selected = await response.json();
      assert.notEqual(selected.id, id);
      assert.deepEqual(selected.pageRange, { start: 3, end: 4 });
      assert.equal(selected.pageCount, 6);
      const retry = await api.settled(selected.id, 'zh-CN');
      assert.equal(retry.status, 'done');
      assert.equal(retry.sourceJobId, id);
      assert.deepEqual(retry.pageRange, selected.pageRange);
      assert.match(retry.warnings[0], /第 3–4 页/);
      for (const jobId of [id, selected.id]) {
        const download = await fetch(`${api.job(jobId)}/original`);
        assert.equal(download.headers.get('content-type'), 'application/pdf');
        assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
      }
      assert.deepEqual(await api.settled(id), original);
      const args = await fetch(`${api.job(selected.id)}/score`).then((r) => r.text());
      assert.match(args, /-sheets\n3-4\n-transcribe\n-export/);
      assert.match(args, /\n--\n.*\/input\.pdf$/);
      const same = await api.retry(id, pages34).then((r) => r.json());
      assert.equal(same.id, selected.id);
      assert.equal(same.reused, true);

      const page4 = '{"pageRange":{"start":4,"end":4}}';
      const { id: failedId } = await api.retry(id, page4).then((r) => r.json());
      assert.notEqual(failedId, selected.id);
      assert.equal((await api.settled(failedId)).status, 'error');
      const { id: singleId } = await api.retry(failedId, page4).then((r) => r.json());
      assert.notEqual(singleId, failedId);
      const single = await api.settled(singleId);
      assert.equal(single.status, 'done');
      assert.match(single.warnings[0], /only page 4 of the original PDF/);
      assert.match(await fetch(`${api.job(singleId)}/score`).then((r) => r.text()), /-sheets\n4\n-transcribe/);
      assert.deepEqual(calls, [
        { pageRange: { start: 3, end: 4 } },
        { pageRange: { start: 4, end: 4 } },
        { pageRange: { start: 4, end: 4 } },
      ]);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const launcher = process.env.SCORECRAFT_REAL_OMR_TEST_BIN;
test(
  'real Audiveris reads physical sheets 3 and 4 and exports those two score pages',
  { skip: !launcher },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-range-omr-'));
    try {
      const bytes = await mixedPdf();
      const engine = createAudiverisEngine({ root, bin: launcher });
      const version = await runProcess(launcher!, ['-version'], { timeoutMs: 30_000, cwd: root });
      assert.equal(version.code, 0);
      t.diagnostic(version.output.match(/Version:\s*[^\n]+/)?.[0] ?? 'Real Audiveris version not reported');
      await withApp(root, engine, async (api) => {
        const id = await api.upload(bytes, 'Synthetic music publication.pdf');
        const failed = await api.settled(id);
        assert.equal(failed.status, 'error');
        const fullLog = await engineLog(root, id);
        assert(fullLog.includes('Sheet input#1 flagged as invalid.'), 'cover must fail recognition');
        assert(fullLog.includes('Sheet input#2 flagged as invalid.'), 'publication notes must fail recognition');
        const response = await api.retry(id, '{"pageRange":{"start":3,"end":4}}');
        assert.equal(response.status, 202);
        const { id: retryId } = await response.json();
        const recognized = await api.settled(retryId);
        assert.equal(recognized.status, 'done', recognized.message);
        assert.match(recognized.warnings[0], /only pages 3–4/);
        const log = await engineLog(root, retryId);
        assert.deepEqual(
          [...new Set(Array.from(log.matchAll(/Loaded image #(\d+)/g), (match) => match[1]))],
          ['3', '4'],
        );
        const scoreResult = await fetch(`${api.job(retryId)}/score`);
        const mxl = unzipSync(new Uint8Array(await scoreResult.arrayBuffer()));
        const xml = strFromU8(mxl['input.xml']);
        assert.equal([...xml.matchAll(/new-page="yes"/g)].length, 1);
        assert.equal([...xml.matchAll(/<measure number=/g)].length, 16);
        const original = await fetch(`${api.job(retryId)}/original`);
        assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);
        t.diagnostic(
          'The full six-page scan failed; retry logged only sheets 3 and 4 and exported 16 measures with one page break. The retry original matches the full six-page PDF byte for byte.',
        );
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
