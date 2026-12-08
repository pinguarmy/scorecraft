import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createAudiverisEngine } from '../../server/engine';
import { engineMessage } from '../../server/engine-messages';
import { readScore } from '../../src/music';

// Stands in for Audiveris: writes one part of quarter notes in 4/4, sheet by sheet. FAKE_PAGES maps a
// PDF resolution ("300" when none is set) to the quarters in each measure of each sheet, for example
// {"300": [[4,4,4],[3,5,3]]}. A sheet given as several lists holds several pages, each after the
// first starting a movement, which Audiveris writes to a file of its own. It reads only the sheets
// that -sheets names, and like Audiveris writes the time signature only where the piece or a
// movement starts. FAKE_UNFINISHED lists, per resolution, sheets it does not finish. Every run is
// logged to FAKE_LOG with its resolution and sheets. With FAKE_BOOK set it also saves its book, as
// Audiveris does, with one system per measure.
const fake = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const output = args[args.indexOf('-output') + 1];
const constant = args.find((arg) => arg.startsWith('org.audiveris.omr.image.ImageLoading.pdfResolution='));
const dpi = constant ? constant.split('=')[1] : '300';
const range = args.includes('-sheets') ? args[args.indexOf('-sheets') + 1] : undefined;
fs.appendFileSync(process.env.FAKE_LOG, dpi + (range ? ' sheets ' + range : '') + '\\n');
const sheets = JSON.parse(process.env.FAKE_PAGES)[dpi];
if (!sheets) process.exit(1);
const pagesOf = (sheet) => (Array.isArray(sheet[0]) ? sheet : [sheet]);
const unfinished = (JSON.parse(process.env.FAKE_UNFINISHED || '{}')[dpi] || []).map(Number);
const done = (number) => !unfinished.includes(number);
const [from, to] = range ? (range.includes('-') ? range.split('-').map(Number) : [Number(range), Number(range)]) : [1, sheets.length];
const name = path.basename(args.at(-1), '.pdf');
if (process.env.FAKE_BOOK) {
  const { zipSync, strToU8 } = require(process.env.FAKE_BOOK);
  const book = sheets.map((sheet, index) => {
    const pages = pagesOf(sheet).map((lengths, k) => '<page id="' + (k + 1) + '"' + (k > 0 ? ' movement-start="true"' : '') + '>' + '<system/>'.repeat(lengths.length) + '</page>').join('');
    return '<sheet number="' + (index + 1) + '"><steps>LOAD' + (index + 1 >= from && index + 1 <= to && done(index + 1) ? ' PAGE' : '') + '</steps>' + pages + '</sheet>';
  }).join('');
  fs.writeFileSync(path.join(output, name + '.omr'), zipSync({ 'book.xml': strToU8('<book>' + book + '</book>') }));
}
const movements = [];
for (let sheet = from; sheet <= to; sheet++)
  if (done(sheet)) pagesOf(sheets[sheet - 1]).forEach((lengths, k) => {
    if (!movements.length || k > 0) movements.push({ timed: k > 0 || sheet === 1, pages: [] });
    movements.at(-1).pages.push(lengths);
  });
const note = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>';
movements.forEach((movement, index) => {
  let number = 0;
  const measures = movement.pages.flatMap((lengths, page) => lengths.map((length, k) => {
    number++;
    const print = page > 0 && k === 0 ? '<print new-page="yes"/>' : '';
    const time = movement.timed ? '<time><beats>4</beats><beat-type>4</beat-type></time>' : '';
    const attributes = number === 1 ? '<attributes><divisions>1</divisions>' + time + '<clef><sign>G</sign><line>2</line></clef></attributes>' : '';
    return '<measure number="' + number + '" width="100">' + print + attributes + note.repeat(length) + '</measure>';
  })).join('');
  const file = name + (movements.length > 1 ? '.mvt' + (index + 1) : '') + '.musicxml';
  fs.writeFileSync(path.join(output, file), '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">' + measures + '</part></score-partwise>');
});
`;

async function setup(
  t: test.TestContext,
  pages: Record<string, Array<number[] | number[][]>>,
  { book = false, unfinished = {} as Record<string, number[]> } = {},
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-read-again-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, 'fake-audiveris.cjs');
  await writeFile(script, fake);
  const input = path.join(root, 'scan.pdf');
  await writeFile(input, '%PDF-1.4\n');
  const log = path.join(root, 'runs.log');
  const engine = createAudiverisEngine({
    root,
    bin: process.execPath,
    argsPrefix: [script],
    env: {
      ...process.env,
      FAKE_LOG: log,
      FAKE_PAGES: JSON.stringify(pages),
      FAKE_UNFINISHED: JSON.stringify(unfinished),
      ...(book ? { FAKE_BOOK: createRequire(import.meta.url).resolve('fflate') } : {}),
    },
  });
  const recognize = async () => {
    const output = path.join(root, 'output');
    await mkdir(output);
    return engine.recognize(input, output);
  };
  const runs = async () => (await readFile(log, 'utf8')).trim().split('\n').sort();
  const lengths = async (file: string) =>
    (await readScore(new Uint8Array(await readFile(file)), file)).parts[0].notes.reduce<number[]>((all, note) => {
      all[note.measure - 1] = (all[note.measure - 1] ?? 0) + 1;
      return all;
    }, []);
  return { recognize, runs, lengths, root };
}

test('a reading whose measures add up is kept without reading again', async (t) => {
  const { recognize, runs } = await setup(t, { '300': [[4, 4, 4, 4, 4]] });
  const result = await recognize();
  assert.match(result.file, /scan\.musicxml$/);
  assert.deepEqual(await runs(), ['300']);
  assert.ok(!result.warnings.includes(engineMessage('readAgain')));
});

test('a weak reading is read again at other resolutions and the best page of each is kept', async (t) => {
  const { recognize, runs, lengths } = await setup(t, {
    // Page 1 reads well at 300 and page 2 at 250; 400 reads neither well.
    '300': [
      [4, 4, 4, 4],
      [3, 5, 3, 4],
    ],
    '400': [
      [4, 3, 3, 4],
      [4, 3, 4, 4],
    ],
    '250': [
      [4, 5, 3, 4],
      [4, 4, 4, 4],
    ],
  });
  const result = await recognize();
  assert.deepEqual(await runs(), ['250', '300', '400']);
  assert.match(result.file, /assembled\.musicxml$/);
  assert.deepEqual(await lengths(result.file), [4, 4, 4, 4, 4, 4, 4, 4]);
  assert.ok(result.warnings.includes(engineMessage('readAgain')));
});

test('a weak reading stays when no other resolution reads better', async (t) => {
  const { recognize, runs } = await setup(t, { '300': [[4, 3, 5, 3, 4]], '400': [[4, 3, 3, 3, 4]] });
  const result = await recognize();
  assert.deepEqual(await runs(), ['250', '300', '400']);
  assert.match(result.file, /scan\.musicxml$/);
  assert.ok(!result.warnings.includes(engineMessage('readAgain')));
});

test('a reading that adds up only because it lost notes does not win', async (t) => {
  const { recognize } = await setup(t, {
    // At 300 every measure is off by a beat; at 400 one measure fits but most notes are gone.
    '300': [[4, 3, 5, 3, 5, 3, 5, 4]],
    '400': [[4, 4, 1, 1, 1, 1, 1, 4]],
  });
  const result = await recognize();
  assert.match(result.file, /scan\.musicxml$/);
});

test('only the weak pages are read again, and each keeps the time signature of the piece', async (t) => {
  const { recognize, runs, lengths } = await setup(
    t,
    {
      // Pages 2 and 3 read badly at 300. At 400 page 2 reads well; at 250 page 3 does, and page 1
      // would read badly, but page 1 is never read again.
      '300': [
        [4, 4, 4, 4],
        [3, 5, 3, 4],
        [4, 3, 5, 4],
        [4, 4, 4, 4],
      ],
      '400': [
        [4, 4, 4, 4],
        [4, 4, 4, 4],
        [4, 3, 3, 4],
        [4, 4, 4, 4],
      ],
      '250': [
        [3, 3, 3, 3],
        [4, 5, 3, 4],
        [4, 4, 4, 4],
        [4, 4, 4, 4],
      ],
    },
    { book: true },
  );
  const result = await recognize();
  assert.deepEqual(await runs(), ['250 sheets 2-3', '300', '400 sheets 2-3']);
  assert.match(result.file, /assembled\.musicxml$/);
  assert.deepEqual(await lengths(result.file), Array(16).fill(4));
  const xml = await readFile(result.file, 'utf8');
  assert.equal(xml.match(/<time>/g)?.length, 1);
  assert.ok(result.warnings.includes(engineMessage('readAgain')));
});

test('weak pages apart are read again apart', async (t) => {
  const { recognize, runs, lengths } = await setup(
    t,
    {
      '300': [
        [4, 3, 5, 4],
        [4, 4, 4, 4],
        [4, 4, 4, 4],
        [4, 5, 3, 4],
      ],
      '400': [
        [4, 4, 4, 4],
        [4, 4, 4, 4],
        [4, 4, 4, 4],
        [4, 4, 4, 4],
      ],
    },
    { book: true },
  );
  const result = await recognize();
  assert.deepEqual(await runs(), ['250 sheets 1', '250 sheets 4', '300', '400 sheets 1', '400 sheets 4']);
  assert.deepEqual(await lengths(result.file), Array(16).fill(4));
});

test('a sheet with movements is read again with all its pages, each page compared on its own', async (t) => {
  const { recognize, runs, lengths } = await setup(
    t,
    {
      // Sheet 1 ends with a new movement that reads badly and runs on to sheet 2, where a third
      // movement starts and reads well; sheet 3 reads well.
      '300': [
        [
          [4, 4, 4, 4],
          [4, 3, 5, 4],
        ],
        [
          [3, 5, 4, 4],
          [4, 4, 4, 4],
        ],
        [4, 4, 4, 4],
      ],
      '400': [
        [
          [4, 4, 4, 4],
          [4, 4, 4, 4],
        ],
        [
          [4, 4, 4, 4],
          [4, 4, 4, 4],
        ],
        [4, 4, 4, 4],
      ],
    },
    { book: true },
  );
  const result = await recognize();
  assert.deepEqual(await runs(), ['250 sheets 1-2', '300', '400 sheets 1-2']);
  assert.deepEqual(await lengths(result.file), Array(20).fill(4));
  assert.ok(result.warnings.includes(engineMessage('readAgain')));
});

test('a reading that finds its movements elsewhere stands in only for its sheets as a whole', async (t) => {
  const { recognize, runs, lengths } = await setup(
    t,
    {
      // At 300 a movement starts halfway down sheet 1 and runs on to sheet 2. At 400 the movement
      // starts on sheet 2, so its pages do not line up with the first reading's: page by page, its
      // last page would wrongly lose to the first reading's last page. As a whole it reads better.
      '300': [
        [
          [4, 4, 4, 4],
          [4, 3, 5, 4],
        ],
        [3, 5, 4, 4],
      ],
      '400': [
        [4, 4, 4, 4, 4, 4, 4, 4],
        [
          [4, 4, 4, 4, 4, 4],
          [3, 5, 3],
        ],
      ],
    },
    { book: true },
  );
  const result = await recognize();
  assert.deepEqual(await runs(), ['250 sheets 1-2', '300', '400 sheets 1-2']);
  assert.deepEqual(await lengths(result.file), [...Array(14).fill(4), 3, 5, 3]);
  assert.ok(result.warnings.includes(engineMessage('readAgain')));
});

test('a reread page that holds other systems than the first reading found is used only when it fills its sheet', async (t) => {
  const { recognize, lengths } = await setup(
    t,
    {
      '300': [
        [
          [4, 4, 4, 4],
          [4, 3, 5, 4],
        ],
        [3, 5, 3, 4],
      ],
      // At 400 the first page of sheet 1 reads well but in five systems, so the movement after it
      // may start elsewhere, and the second reads badly: neither page of sheet 1 is used. Sheet 2
      // reads well in five systems, and as the whole sheet it is the same music.
      '400': [
        [
          [4, 4, 4, 4, 4],
          [1, 1, 1, 1],
        ],
        [4, 4, 4, 4, 4],
      ],
    },
    { book: true },
  );
  const result = await recognize();
  assert.deepEqual(await lengths(result.file), [4, 4, 4, 4, 4, 3, 5, 4, 4, 4, 4, 4, 4]);
  assert.ok(result.warnings.includes(engineMessage('readAgain')));
});

test('a reread that did not finish every sheet it read never stands in for them', async (t) => {
  const { recognize, runs, lengths } = await setup(
    t,
    {
      '300': [
        [3, 5, 3, 5],
        [5, 3, 5, 3],
      ],
      // At 400 sheet 1 reads well, but sheet 2 does not finish: as a whole, the reading lacks it.
      '400': [
        [4, 4, 4, 4],
        [4, 4, 4, 4],
      ],
    },
    { book: true, unfinished: { '400': [2] } },
  );
  const result = await recognize();
  assert.deepEqual(await runs(), ['250 sheets 1-2', '300', '400 sheets 1-2']);
  assert.deepEqual(await lengths(result.file), [3, 5, 3, 5, 5, 3, 5, 3]);
});
