import assert from 'node:assert/strict';
import test from 'node:test';
import { readScore, updateNoteXml } from '../../src/music/index';
import { compareWithScan } from '../../src/app/scan-diff';

const xml = (measure: string) =>
  `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${measure}</measure></part></score-partwise>`;
const note = (step: string, duration = 1, chord = false) =>
  `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration></note>`;

test('reports only pitch changes and pairs chord tones in order', async () => {
  const scan = await readScore(xml(note('C') + note('E', 1, true) + note('D') + note('F', 2)));
  const first = scan.parts[0].notes[0];
  const edited = await readScore(updateNoteXml(scan.xml, first.id, first.midi + 2));
  const result = compareWithScan(scan, edited);
  assert.equal(result.unmatched, 0);
  assert.equal(result.scanPitch.size, 4);
  assert.deepEqual(
    result.changes.map((c) => [c.note.midi, c.scanMidi]),
    [[62, 60]],
  );
  assert.equal(compareWithScan(scan, scan).changes.length, 0);
});

test('never matches notes whose position or length changed', async () => {
  const scan = await readScore(xml(note('C') + note('D') + note('E', 2)));
  const other = await readScore(xml(note('C') + note('D', 2) + note('G')));
  const result = compareWithScan(scan, other);
  assert.equal(result.unmatched, 2);
  assert.equal(result.changes.length, 0);
  assert.equal(result.scanPitch.size, 1);
});
