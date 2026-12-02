import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import { readScore, transposeXml, updateNoteXml } from '../../src/music/index';

const wrap = (body: string, metadata = '') =>
  `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Test</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name><midi-instrument id="I1"><midi-program>1</midi-program></midi-instrument></score-part></part-list>${metadata}<part id="P1">${body}</part></score-partwise>`;
const note = (pitch = 'C', duration = 4, extra = '') =>
  `<note>${extra}<pitch><step>${pitch}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice></note>`;
const attributes =
  '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';

test('original CC0 piano fixture has 8 measures, stable IDs and independent hands', async () => {
  const xml = await readFile('public/samples/first-light.musicxml', 'utf8');
  const score = await readScore(xml);
  assert.equal(score.title, 'First Light · 初光');
  assert.equal(score.tempo, 88);
  assert.equal(score.totalBeats, 32);
  assert.equal(score.measures.length, 8);
  assert.equal(score.measures[4].startBeat, 16);
  assert.deepEqual(
    score.parts.map((p) => p.id),
    ['P1-staff1', 'P1-staff2'],
  );
  assert.equal(score.parts[0].notes.length, 23);
  assert.equal(score.parts[1].notes.length, 15);
  assert.equal(score.parts[0].notes[0].id, 'p0-m0-n0');
  assert.equal(score.parts[1].notes[0].beat, 0);
  assert.equal(score.warnings.length, 0);
  assert.match(score.xml, /CC0 1.0 Universal/);
  const reread = await readScore(score.xml);
  assert.deepEqual(
    reread.parts.flatMap((p) => p.notes.map((n) => n.id)),
    score.parts.flatMap((p) => p.notes.map((n) => n.id)),
  );
});

test('a measure-level sound sets the initial tempo and dynamics without a printed direction', async () => {
  const score = await readScore(
    wrap(
      `<measure number="1">${attributes}<sound tempo="72" dynamics="40"/>${note()}</measure><measure number="2"><direction><sound tempo="96"/></direction>${note()}</measure>`,
    ),
  );
  assert.equal(score.tempo, 72);
  assert.equal(score.parts[0].notes[0].velocity, 36);
  assert.deepEqual(
    score.measures.map(({ tempo }) => tempo),
    [72, 96],
  );
  assert.deepEqual(score.warnings, []);
});

test('backup, forward, chord, rest and tied continuation preserve quarter beats', async () => {
  const xml = wrap(
    `<measure number="1">${attributes}${note('C', 8, '<tie type="start"/>')}${note('E', 8, '<chord/>')}<forward><duration>4</duration></forward><note><rest/><duration>4</duration></note><backup><duration>16</duration></backup><note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>2</voice></note></measure><measure number="2">${note('C', 8, '<tie type="stop"/>')}${note('D', 8)}</measure>`,
  );
  const score = await readScore(xml);
  const notes = score.parts[0].notes;
  assert.deepEqual(
    notes.map((n) => [n.midi, n.beat, n.duration]),
    [
      [60, 0, 2],
      [64, 0, 2],
      [55, 0, 4],
      [60, 4, 2],
      [62, 6, 2],
    ],
  );
  // Non-contiguous tie at beat 2->4 cannot be sustained and must warn.
  assert.ok(score.warnings.some((w) => /unmatched tie/i.test(w)));
});

test('tie chains merge and correction updates connected continuations', async () => {
  const xml = wrap(
    `<measure number="1">${attributes}${note('C', 16, '<tie type="start"/>')}</measure><measure number="2">${note('C', 16, '<tie type="stop"/>')}</measure>`,
  );
  const score = await readScore(xml);
  assert.equal(score.parts[0].notes.length, 1);
  assert.equal(score.parts[0].notes[0].duration, 8);
  const corrected = await readScore(updateNoteXml(score.xml, 'p0-m0-n0', 61));
  assert.equal(corrected.parts[0].notes.length, 1);
  assert.equal(corrected.parts[0].notes[0].midi, 61);
  assert.equal(corrected.parts[0].notes[0].duration, 8);
});

test('MXL reads declared container root, ArrayBuffer and utf16 XML work', async () => {
  const xml = wrap(`<measure number="1">${attributes}${note()}</measure>`);
  const zipped = zipSync({
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="scores/main.musicxml"/></rootfiles></container>',
    ),
    'scores/main.musicxml': strToU8(xml),
  });
  assert.equal((await readScore(zipped)).parts[0].notes[0].midi, 60);
  const bytes = new Uint8Array(strToU8(xml));
  assert.equal((await readScore(bytes.buffer)).measures.length, 1);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]);
  assert.equal((await readScore(utf16)).title, 'Test');
});

test('MXL uses the declared primary score rather than the order of archive entries', async () => {
  const xml = (step: string) => strToU8(wrap(`<measure number="1">${attributes}${note(step)}</measure>`));
  const choir = { 'choir.musicxml': xml('C') };
  const piano = { 'scores/piano.xml': xml('E') };
  for (const files of [
    { ...choir, ...piano },
    { ...piano, ...choir },
  ]) {
    await assert.rejects(readScore(zipSync(files)), /does not identify the main score/);
    const container = `<c:container xmlns:c="urn:oasis:names:tc:opendocument:xmlns:container"><c:rootfiles><c:rootfile full-path="scores/piano.xml"/><c:rootfile full-path="choir.musicxml"/></c:rootfiles></c:container>`;
    const declared = await readScore(zipSync({ ...files, 'META-INF/container.xml': strToU8(container) }));
    assert.equal(declared.parts[0].notes[0].midi, 64);
  }
  assert.equal((await readScore(zipSync(piano))).parts[0].notes[0].midi, 64);
  for (const first of ['<rootfile/>', '<rootfile full-path="missing.xml"/>']) {
    const container = `<container><rootfiles>${first}<rootfile full-path="choir.musicxml"/></rootfiles></container>`;
    await assert.rejects(
      readScore(zipSync({ ...choir, 'META-INF/container.xml': strToU8(container) })),
      /primary score/,
    );
  }
});

test('transpose preserves IDs and corrects key and explicit accidental', async () => {
  const xml = wrap(
    `<measure number="1">${attributes.replace('<time>', '<key><fifths>0</fifths></key><time>')}${note('C', 4, '<accidental>natural</accidental>')}</measure>`,
  );
  const original = await readScore(xml);
  assert.match(transposeXml(original.xml, 0), /<accidental>natural<\/accidental>/);
  const shifted = await readScore(transposeXml(original.xml, 2));
  assert.equal(shifted.parts[0].notes[0].midi, 62);
  assert.equal(shifted.parts[0].notes[0].id, original.parts[0].notes[0].id);
  assert.match(shifted.xml, /<fifths>2<\/fifths>/);
  assert.doesNotMatch(shifted.xml, /<accidental>/);
  assert.throws(() => updateNoteXml(original.xml, 'missing', 60), /note not found/i);
  assert.throws(() => updateNoteXml(original.xml, 'p0-m0-n0', 128), /pitch/i);
  assert.throws(() => transposeXml(original.xml, NaN), /transpos/i);
});

const clarinetInterval = '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>';

test('a part-wide MusicXML transposition persists until the next measure-boundary change', async () => {
  const xml = wrap(
    `<measure number="1">${attributes.replace('</attributes>', `${clarinetInterval}</attributes>`)}${note()}</measure>
    <measure number="2">${note()}</measure>
    <measure number="3"><attributes><transpose><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose></attributes>${note()}</measure>
    <measure number="4"><attributes><transpose><chromatic>0</chromatic></transpose></attributes>${note()}</measure>`,
  )
    .replace('</part-list>', '<score-part id="P2"><part-name>Piano</part-name></score-part></part-list>')
    .replace(
      '</score-partwise>',
      `<part id="P2"><measure number="1">${attributes}${note()}</measure></part></score-partwise>`,
    );
  const score = await readScore(xml);
  const pitches = (s: typeof score) => s.parts[0].notes.map(({ midi, soundingMidi }) => [midi, soundingMidi]);
  assert.deepEqual(pitches(score), [
    [60, 58],
    [60, 58],
    [60, 46],
    [60, undefined],
  ]);
  assert.equal(score.parts[1].notes[0].midi, 60);
  assert.equal(score.parts[1].notes[0].soundingMidi, undefined);
  assert.ok(score.xml.includes(clarinetInterval));
  assert.ok(!score.warnings.some((warning) => warning.includes('unsupported instrument transposition')));
  assert.deepEqual(pitches(await readScore(score.xml)), pitches(score));

  const corrected = await readScore(updateNoteXml(score.xml, score.parts[0].notes[0].id, 62));
  assert.deepEqual(pitches(corrected)[0], [62, 60]);
  assert.ok(corrected.xml.includes(clarinetInterval));
});

test('unsupported instrument transposition leaves the entire part at written pitch and warns', async () => {
  for (const unsupported of [
    '<transpose number="2"><chromatic>-2</chromatic></transpose>',
    '<transpose><chromatic>0</chromatic><double/></transpose>',
    '<transpose><chromatic>-1.5</chromatic></transpose>',
    '<transpose><diatonic>-1</diatonic></transpose>',
  ]) {
    const score = await readScore(
      wrap(
        `<measure number="1">${attributes.replace('</attributes>', `${clarinetInterval}</attributes>`)}${note()}</measure>
      <measure number="2"><attributes>${unsupported}</attributes>${note()}</measure>`,
      ),
    );
    assert.deepEqual(
      score.parts[0].notes.map((n) => [n.midi, n.soundingMidi]),
      [
        [60, undefined],
        [60, undefined],
      ],
    );
    assert.ok(score.warnings.some((warning) => warning.includes('unsupported instrument transposition')));
  }
  const midMeasure = await readScore(
    wrap(`<measure number="1">${attributes}${note()}<attributes>${clarinetInterval}</attributes>${note()}</measure>`),
  );
  assert.ok(midMeasure.parts[0].notes.every((n) => n.soundingMidi === undefined));
  assert.ok(midMeasure.warnings.some((warning) => warning.includes('unsupported instrument transposition')));
});

test('instrument transposition never shifts an explicitly mapped drum key', async () => {
  const xml = wrap(
    `<measure number="1">${attributes.replace('</attributes>', `${clarinetInterval}</attributes>`)}${note()}<note><unpitched><display-step>C</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="I1"/></note></measure>`,
  ).replace('<midi-program>1</midi-program>', '<midi-unpitched>39</midi-unpitched>');
  const [pitched, drum] = (await readScore(xml)).parts[0].notes;
  assert.equal(pitched.soundingMidi, 58);
  assert.equal(drum.midi, 38);
  assert.equal(drum.percussion, 38);
  assert.equal(drum.soundingMidi, undefined);
});

test('transposed scales use the target key spelling, including flats and octave boundaries', async () => {
  const source = wrap(
    `<measure number="1">${attributes.replace('<time>', '<key><fifths>0</fifths></key><time>')}${['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((step) => note(step)).join('')}</measure>`,
  );
  const spelling = (xml: string) =>
    Array.from(
      xml.matchAll(/<pitch><step>([A-G])<\/step>(?:<alter>(-?\d)<\/alter>)?<octave>(-?\d+)<\/octave><\/pitch>/g),
      (match) => [match[1], Number(match[2] || 0), Number(match[3])],
    );
  const flat = transposeXml(source, 1);
  assert.match(flat, /<fifths>-5<\/fifths>/);
  assert.deepEqual(spelling(flat), [
    ['D', -1, 4],
    ['E', -1, 4],
    ['F', 0, 4],
    ['G', -1, 4],
    ['A', -1, 4],
    ['B', -1, 4],
    ['C', 0, 5],
  ]);
  assert.deepEqual(spelling(transposeXml(source, 6)), [
    ['F', 1, 4],
    ['G', 1, 4],
    ['A', 1, 4],
    ['B', 0, 4],
    ['C', 1, 5],
    ['D', 1, 5],
    ['E', 1, 5],
  ]);
  assert.deepEqual(
    (await readScore(flat)).parts[0].notes.map((n) => n.midi),
    [61, 63, 65, 66, 68, 70, 72],
  );
});

test('pickup duration, tempo/time changes and repeats are honest', async () => {
  const xml = wrap(
    `<measure number="0" implicit="yes">${attributes}<direction><sound tempo="92"/></direction>${note()}</measure><measure number="1"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="120"/></direction>${note('D', 12)}<barline><repeat direction="backward"/></barline></measure>`,
  );
  const score = await readScore(xml);
  assert.equal(score.tempo, 92);
  assert.equal(score.measures[0].duration, 1);
  assert.equal(score.measures[1].startBeat, 1);
  assert.equal(score.totalBeats, 4);
  assert.equal(score.playback?.expanded, true);
  assert.equal(score.playback?.totalBeats, 8);
  assert.deepEqual(
    score.measures.map(({ tempo }) => tempo),
    [92, 120],
  );
  assert.deepEqual(score.warnings, [
    'The time signature changes. Measure boundaries are preserved; the metronome counts quarter notes.',
  ]);
});

test('mixed-denominator time signatures use every beats/beat-type pair for timing and tied corrections', async () => {
  // 2/4 + 3/8 is 3.5 quarter notes. The first tie spans a barline.
  // The second ends early: the implicit silence in bar 3 breaks the tie.
  const meter =
    '<attributes><divisions>4</divisions><time><beats>2</beats><beat-type>4</beat-type><beats>3</beats><beat-type>8</beat-type></time></attributes>';
  const xml = wrap(
    `<measure number="1">${meter}<note><rest measure="yes"/><duration>14</duration></note></measure>` +
      `<measure number="2">${note('C', 14, '<tie type="start"/>')}</measure>` +
      `<measure number="3">${note('C', 4, '<tie type="stop"/>')}${note('E', 4, '<tie type="start"/>')}</measure>` +
      `<measure number="4">${note('E', 4, '<tie type="stop"/>')}</measure>`,
  );
  const score = await readScore(xml);
  assert.equal(score.beatsPerMeasure, 3.5);
  assert.deepEqual(
    score.measures.map(({ startBeat, duration }) => [startBeat, duration]),
    [
      [0, 3.5],
      [3.5, 3.5],
      [7, 3.5],
      [10.5, 3.5],
    ],
  );
  assert.equal(score.totalBeats, 14);
  assert.ok(!score.warnings.some((warning) => warning.includes('exceed the time signature')));
  const correctedTie = await readScore(updateNoteXml(score.xml, 'p0-m2-n0', 62));
  const correctedGap = await readScore(updateNoteXml(correctedTie.xml, 'p0-m2-n1', 65));
  assert.deepEqual(
    correctedGap.parts[0].notes.map(({ midi, beat, duration }) => [midi, beat, duration]),
    [
      [62, 3.5, 4.5],
      [65, 8, 1],
      [64, 10.5, 1],
    ],
  );
});

test('malformed, unsafe and unsupported XML fail with actionable errors', async () => {
  await assert.rejects(readScore('<score-partwise><part></score-partwise>'), /invalid MusicXML/i);
  await assert.rejects(readScore('<score-partwise><part id=P1/></score-partwise>'), /invalid MusicXML/i);
  await assert.rejects(readScore('<score-timewise/>'), /score-partwise/);
  await assert.rejects(readScore('<!DOCTYPE a [<!ENTITY x "a">]><score-partwise/>'), /entities/i);
  await assert.rejects(readScore(''), /empty/i);
  await assert.rejects(readScore('<score-partwise/>'), /no readable parts or measures/i);
});

test('cue notes participate in timing and extent calculation without sounding, normal and chord notes follow', async () => {
  const cueXml = wrap(
    `<measure number="1">${attributes}<note><cue/><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note>${note('D', 4)}<note><cue/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note>${note('G', 4, '<chord/>')}</measure>`,
  );
  const score = await readScore(cueXml);
  const notes = score.parts[0].notes;
  assert.equal(notes.length, 2, 'cue notes do not sound and are not emitted in score notes');
  assert.equal(notes[0].midi, 62, 'D4 sounds');
  assert.equal(notes[0].beat, 1, 'cue note duration (1 beat) advanced cursor for following normal note');
  assert.equal(notes[0].duration, 1);
  assert.equal(notes[1].midi, 67, 'G4 sounds');
  assert.equal(notes[1].beat, 2, 'cue note established previous note position for chord note');
  assert.equal(notes[1].duration, 1);
  assert.equal(score.measures[0].duration, 4);
});
