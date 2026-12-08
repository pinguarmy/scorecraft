import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAudiverisEngine } from '../../server/engine';
import { engineMessage } from '../../server/engine-messages';
import { readScore } from '../../src/music';

// Stands in for Audiveris: writes one part of quarter notes in 4/4, page by page. FAKE_PAGES maps a
// PDF resolution ("300" when none is set) to the quarters in each measure of each page, for example
// {"300": [[4,4,4],[3,5,3]]}. Every run is logged to FAKE_LOG with its resolution.
const fake = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const output = args[args.indexOf('-output') + 1];
const constant = args.find((arg) => arg.startsWith('org.audiveris.omr.image.ImageLoading.pdfResolution='));
const dpi = constant ? constant.split('=')[1] : '300';
fs.appendFileSync(process.env.FAKE_LOG, dpi + '\\n');
const pages = JSON.parse(process.env.FAKE_PAGES)[dpi];
if (!pages) process.exit(1);
let number = 0;
const note = '<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>';
const measures = pages.flatMap((lengths, page) => lengths.map((length, index) => {
  number++;
  const print = page > 0 && index === 0 ? '<print new-page="yes"/>' : '';
  const attributes = number === 1 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : '';
  return '<measure number="' + number + '" width="100">' + print + attributes + note.repeat(length) + '</measure>';
})).join('');
fs.writeFileSync(path.join(output, 'scan.musicxml'), '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">' + measures + '</part></score-partwise>');
`;

async function setup(t: test.TestContext, pages: Record<string, number[][]>) {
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
    env: { ...process.env, FAKE_LOG: log, FAKE_PAGES: JSON.stringify(pages) },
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
  return { recognize, runs, lengths };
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
