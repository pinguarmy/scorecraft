import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { zipSync, strToU8 } from 'fflate';
import { createAudiverisEngine, type RecognitionEngine } from '../../server/engine';
import { createApp, RECOGNITION_REVISION } from '../../server/app';
import { readScore } from '../../src/music';
const coverError =
  'WARN [input#1] Book | Error processing stub org.audiveris.omr.step.StepException: No regularly spaced lines found\nException occurred java.lang.Exception: Error in reaching step PAGE';
function book(first = 'invalid', remaining = 'PAGE', pages = 3) {
  return zipSync({
    'book.xml': strToU8(
      `<book><sheet number="1"${first === 'invalid' ? ' invalid="true"' : ''}><steps>${first === 'PAGE' ? 'LOAD PAGE' : 'LOAD BINARY'}</steps></sheet>${Array.from({ length: pages - 1 }, (_, i) => `<sheet number="${i + 2}"${remaining === 'invalid' ? ' invalid="true"' : ''}><steps>LOAD ${remaining}</steps></sheet>`).join('')}</book>`,
    ),
  });
}
async function fixture(log = coverError, archive = book(), unsafe = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-auto-cover-'));
  const output = path.join(root, 'output');
  await mkdir(output);
  const original = path.join(output, 'input.omr');
  if (unsafe) {
    await writeFile(path.join(root, 'outside.omr'), archive);
    await symlink(path.join(root, 'outside.omr'), original);
  } else await writeFile(original, archive);
  await writeFile(path.join(root, 'input.pdf'), '%PDF-test');
  await writeFile(path.join(output, 'input.log'), log);
  const bin = path.join(root, 'engine');
  await writeFile(
    bin,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> calls.txt\ncase " $* " in *" -transcribe "*) echo 'Error in reaching step PAGE'; exit 1;; esac\nlast=''\nfor arg in "$@"; do last="$arg"; done\nprintf '<score-partwise/>' > "$(dirname "$last")/recovery.musicxml"\nexit 0\n`,
    { mode: 0o755 },
  );
  return {
    root,
    output,
    original,
    input: path.join(root, 'input.pdf'),
    engine: createAudiverisEngine({ root, bin }),
    async close() {
      assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-auto-cover-')));
      await rm(root, { recursive: true, force: true });
    },
  };
}
test('confirmed first nonmusic page automatically exports all remaining complete pages in same call', async () => {
  const f = await fixture();
  try {
    const before = await readFile(f.original);
    const inputBefore = await readFile(f.input);
    const result = await f.engine.recognize(f.input, f.output);
    assert.equal(result.autoSkippedCover, true);
    assert.deepEqual(result.skippedPages, [1]);
    assert.equal(result.pageCount, 3);
    assert(result.file.endsWith('/autocover/recovery.musicxml'));
    assert(result.warnings.some((w) => /automatically skipped page 1/i.test(w)));
    const calls = (await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n');
    assert.equal(calls.length, 2);
    assert.match(calls[0], /-transcribe/);
    assert.match(calls[1], /-sheets 2-3/);
    assert.doesNotMatch(calls[1], /-transcribe/);
    assert.deepEqual(await readFile(f.original), before);
    assert.deepEqual(await readFile(f.input), inputBefore);
  } finally {
    await f.close();
  }
});
test('other failures with finished pages export them without claiming a cover skip', async () => {
  const cases = [
    { log: coverError.replace('#1', '#2'), archive: book() },
    { log: 'WARN [input#1] Error processing stub java.lang.NullPointerException\n' + coverError, archive: book() },
  ];
  for (const item of cases) {
    const f = await fixture(item.log, item.archive);
    try {
      const result = await f.engine.recognize(f.input, f.output);
      assert.equal(result.autoSkippedCover, undefined);
      assert.equal(result.skippedPages, undefined);
      assert.equal(result.pageCount, 3);
      assert(result.file.endsWith('/pages-2-3/recovery.musicxml'));
      assert(result.warnings.some((w) => /Page 1 has no staff lines Audiveris could find/.test(w)));
      assert(!result.warnings.some((w) => /left out/.test(w)));
      const calls = (await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n');
      assert.equal(calls.length, 2);
      assert.match(calls[1], /-sheets 2-3 -export/);
      assert.doesNotMatch(calls[1], /-transcribe/);
    } finally {
      await f.close();
    }
  }
});
test('a book whose pages all finished is exported from its archive when the book itself failed', async () => {
  const f = await fixture(
    'WARN [] Book | Future exception\njava.lang.IndexOutOfBoundsException: Index 0 out of bounds for length 0\nException occurred java.lang.Exception: Error in reaching step PAGE',
    book('PAGE'),
  );
  try {
    const result = await f.engine.recognize(f.input, f.output);
    assert.equal(result.pageCount, 3);
    assert(result.file.endsWith('/pages-1-3/recovery.musicxml'));
    assert(!result.warnings.some((w) => /left out|no staff lines/.test(w)));
    const calls = (await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n');
    assert.equal(calls.length, 2);
    assert.match(calls[1], /-sheets 1-3 -export/);
    assert.doesNotMatch(calls[1], /-transcribe/);
  } finally {
    await f.close();
  }
});
test('staff-less, one page and symlink archives refuse automatic recovery', async () => {
  const cases = [
    { log: coverError, archive: book('invalid', 'invalid') },
    { log: coverError, archive: book('invalid', 'PAGE', 1) },
    { log: coverError, archive: book(), unsafe: true },
  ];
  for (const item of cases) {
    const f = await fixture(item.log, item.archive, item.unsafe);
    try {
      await assert.rejects(f.engine.recognize(f.input, f.output));
      assert.equal((await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n').length, 1);
    } finally {
      await f.close();
    }
  }
});
test('ordinary HTTP job publishes automatic skip metadata without error state or manual retry', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-auto-cover-http-'));
  const engine: RecognitionEngine = {
    health: async () => ({ available: true, name: 'Audiveris' }),
    recognize: async (_input, output) => {
      await mkdir(output, { recursive: true });
      const file = path.join(output, 'score.musicxml');
      await writeFile(file, '<score-partwise/>');
      return {
        file,
        warnings: ['Automatically skipped page 1.'],
        skippedPages: [1],
        pageCount: 3,
        autoSkippedCover: true,
      };
    },
  };
  const instance = await createApp({ root, engine });
  const server = instance.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const form = new FormData();
    form.set('file', new Blob(['%PDF-test'], { type: 'application/pdf' }), 'score.pdf');
    const response = await fetch(`${base}/api/recognize`, { method: 'POST', body: form });
    assert.equal(response.status, 202);
    const { id } = await response.json();
    let job;
    for (let i = 0; i < 100; i++) {
      job = await fetch(`${base}/api/jobs/${id}`).then((r) => r.json());
      assert.notEqual(job.status, 'error');
      if (job.status === 'done') break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(job.status, 'done');
    assert.equal(job.autoSkippedCover, true);
    assert.deepEqual(job.skippedPages, [1]);
    assert.equal(job.pageCount, 3);
    assert.equal(job.sourceJobId, undefined);
    const metadata = JSON.parse(await readFile(path.join(root, '.data/jobs', id, 'job.json'), 'utf8'));
    assert.equal(metadata.recognitionRevision, RECOGNITION_REVISION);
    assert.equal(metadata.autoSkippedCover, true);
    assert.equal(await fetch(`${base}/api/jobs/${id}/original`).then((r) => r.text()), '%PDF-test');
  } finally {
    instance.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-auto-cover-http-')));
    await rm(root, { recursive: true, force: true });
  }
});
test('a cover page Audiveris removes for its tiny staff spacing is skipped like a page with no staff lines', async () => {
  const removed =
    'WARN [input#1] SheetStub | With a too low interline value of 9 pixels, either this sheet contains no multi-line staves\nWARN [input#1] Book | Error processing stub org.audiveris.omr.step.StepException: Sheet removed\nException occurred java.lang.Exception: Error in reaching step PAGE';
  const f = await fixture(removed);
  try {
    const result = await f.engine.recognize(f.input, f.output);
    assert.equal(result.autoSkippedCover, true);
    assert.deepEqual(result.skippedPages, [1]);
  } finally {
    await f.close();
  }
});

/** A fake Audiveris that cannot finish a fresh read of the PDF unless it renders the page at 200 DPI. */
async function rereadFixture(archive: ReturnType<typeof book>) {
  const f = await fixture('WARN [input#2] Error processing stub java.lang.NullPointerException', archive);
  const page = (step: string) =>
    `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;
  await writeFile(
    path.join(f.root, 'engine'),
    [
      '#!/bin/sh',
      `printf '%s\\n' "$*" >> calls.txt`,
      "sheets=''; out=''; res=''; prev=''",
      'for arg in "$@"; do',
      '  case "$prev" in -sheets) sheets="$arg";; -output) out="$arg";; esac',
      '  case "$arg" in *pdfResolution=*) res="${arg##*=}";; esac',
      '  prev="$arg"',
      'done',
      `case " $* " in *" -transcribe "*) [ "$res" = 200 ] || { echo 'Error in reaching step PAGE'; exit 1; };; esac`,
      'case "${sheets%%-*}" in 1) step=C;; 2) step=D;; *) step=E;; esac',
      `printf '%s' '${page('STEP')}' | sed "s/STEP/$step/" > "$out/page.musicxml"`,
      'exit 0',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  return f;
}

test('pages that stopped partway are read again on their own and joined in page order', async () => {
  const f = await rereadFixture(book('PAGE', 'GRID'));
  try {
    const result = await f.engine.recognize(f.input, f.output);
    assert.equal(result.pageCount, 3);
    assert(result.file.endsWith('/assembled.musicxml'));
    const score = await readScore(await readFile(result.file, 'utf8'), 'assembled.musicxml');
    assert.deepEqual(
      score.parts.flatMap((part) => part.notes.map((item) => item.midi)),
      [60, 62, 64],
    );
    assert(result.warnings.some((w) => /stopped partway through pages 2, 3/.test(w)));
    assert(!result.warnings.some((w) => /left out/.test(w)));
    const calls = (await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n');
    assert.match(calls[1], /-sheets 1 -export/);
    assert.match(calls[2], /pdfResolution=400 -sheets 2 -transcribe/);
    assert.match(calls[3], /pdfResolution=250 -sheets 2 -transcribe/);
    assert.match(calls[4], /pdfResolution=200 -sheets 2 -transcribe/);
    assert.match(calls[7], /pdfResolution=200 -sheets 3 -transcribe/);
    assert.equal(calls.length, 8);
  } finally {
    await f.close();
  }
});

test('a page that fails every reread is left out, and with nothing saved the scan still fails', async () => {
  const f = await rereadFixture(book('invalid', 'GRID'));
  try {
    await writeFile(path.join(f.root, 'engine'), `#!/bin/sh\nprintf '%s\\n' "$*" >> calls.txt\nexit 1\n`, {
      mode: 0o755,
    });
    await assert.rejects(f.engine.recognize(f.input, f.output));
    const calls = (await readFile(path.join(f.root, 'calls.txt'), 'utf8')).trim().split('\n');
    // The first read, then pages 2 and 3 at three resolutions each; page 1 has no staves and is not retried.
    assert.equal(calls.length, 7);
    assert(calls.slice(1).every((call) => /pdfResolution=\d+ -sheets [23] -transcribe/.test(call)));
  } finally {
    await f.close();
  }
});
