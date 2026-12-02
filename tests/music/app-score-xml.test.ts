import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMParser,
  XMLSerializer,
  type Document as XmldomDocument,
  type Element as XmldomElement,
} from '@xmldom/xmldom';
import { readScore } from '../../src/music/index';
import { editScoreMetadata, readInitialMeter, sourcePartName } from '../../src/app/score-xml';
import type { XmlDom } from '../../src/app/score-xml';
import { describePracticeExport, musicXmlFilename } from '../../src/app/practice-export';
import {
  effectiveMutedParts,
  measureIndexAt,
  noteLabel,
  pitchName,
  practiceSummary,
  tempoPresets,
  writtenNoteName,
} from '../../src/app/score-helpers';

const dom: XmlDom = {
  parse: (xml) => new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document,
  serialize: (doc) => new XMLSerializer().serializeToString(doc as unknown as XmldomDocument),
};
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const text = (xml: string, tag: string) => parse(xml).getElementsByTagName(tag)[0]?.textContent;

const body = `<part-list><score-part id="P1"><part-name>Voice 1</part-name></score-part><score-part id="P2"><part-name></part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>3</beats><beat-type>8</beat-type></time></attributes><note id="n1"><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration></note></measure>
<measure number="2"><note id="n2"><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration></note></measure></part>
<part id="P2"><measure number="1"><note><rest/><duration>3</duration></note></measure><measure number="2"><note><rest/><duration>3</duration></note></measure></part>`;
const bare = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">${body}</score-partwise>`;
const withMetadata = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-number>7</work-number><work-title>Old</work-title></work><identification><creator type="lyricist">Poet</creator><creator type="composer">Old composer</creator></identification>${body}</score-partwise>`;

test('editScoreMetadata adds work and identification in MusicXML order when missing', () => {
  const result = editScoreMetadata(bare, { title: '  晨光  ', composer: ' 某人 ' }, dom);
  const root = parse(result).documentElement;
  assert.ok(root);
  const elements = Array.from(root.childNodes).filter((node): node is XmldomElement => node.nodeType === 1);
  assert.deepEqual(
    elements.slice(0, 3).map((el) => el.tagName),
    ['work', 'identification', 'part-list'],
  );
  assert.equal(text(result, 'work-title'), '晨光');
  assert.equal(text(result, 'creator'), '某人');
  assert.equal(parse(result).getElementsByTagName('creator')[0].getAttribute('type'), 'composer');
});

test('editScoreMetadata edits existing elements in place and keeps unrelated metadata', () => {
  const result = editScoreMetadata(withMetadata, { title: '', composer: 'x'.repeat(250) }, dom);
  const doc = parse(result);
  assert.equal(doc.getElementsByTagName('work').length, 1);
  assert.equal(text(result, 'work-number'), '7');
  assert.equal(text(result, 'work-title'), 'Untitled score');
  const creators = Array.from(doc.getElementsByTagName('creator'));
  assert.deepEqual(
    creators.map((el) => [el.getAttribute('type'), el.textContent?.length]),
    [
      ['lyricist', 4],
      ['composer', 200],
    ],
  );
  assert.equal(doc.getElementsByTagName('note').length, 4);
});

test('editScoreMetadata keeps a default MusicXML namespace and orders a new header around movement and credits', () => {
  const ns = 'http://www.musicxml.org/ns/musicxml';
  const source = bare
    .replace('<score-partwise version="4.0">', `<score-partwise version="4.0" xmlns="${ns}">`)
    .replace(
      '<part-list>',
      '<movement-title>Second</movement-title><identification><encoding><software>x</software></encoding></identification><credit page="1"/><part-list>',
    );
  const result = editScoreMetadata(source, { title: 'T', composer: 'C' }, dom);
  assert.equal(result.includes('xmlns=""'), false);
  const root = parse(result).documentElement;
  assert.ok(root);
  const elements = Array.from(root.childNodes).filter((node): node is XmldomElement => node.nodeType === 1);
  assert.deepEqual(
    elements.map((el) => [el.localName, el.namespaceURI]).slice(0, 5),
    ['work', 'movement-title', 'identification', 'credit', 'part-list'].map((name) => [name, ns]),
  );
  const identification = elements[2];
  assert.deepEqual(
    Array.from(identification.childNodes)
      .filter((node): node is XmldomElement => node.nodeType === 1)
      .map((el) => el.localName),
    ['creator', 'encoding'],
  );
  assert.equal(parse(result).getElementsByTagNameNS(ns, 'creator').length, 1);
  assert.equal(parse(result).getElementsByTagNameNS(ns, 'work-title')[0].textContent, 'T');
});

test('editScoreMetadata leaves unqualified MusicXML unqualified', () => {
  const result = editScoreMetadata(bare, { title: 'T', composer: 'C' }, dom);
  assert.equal(result.includes('xmlns'), false);
});

test('editScoreMetadata rejects a document the parser marked as broken', () => {
  const broken: XmlDom = { ...dom, parse: () => dom.parse('<html><parsererror>bad</parsererror></html>') };
  assert.throws(
    () => editScoreMetadata(bare, { title: 'a', composer: 'b' }, broken),
    /Could not parse the original MusicXML/,
  );
});

test('readInitialMeter reads the first time signature and falls back to 4/4 values', () => {
  assert.deepEqual(readInitialMeter(bare, dom), { beats: 3, beatType: 8 });
  assert.deepEqual(readInitialMeter(bare.replace('<beats>3</beats>', '<beats>40</beats>'), dom), {
    beats: 4,
    beatType: 8,
  });
  assert.deepEqual(readInitialMeter(bare.replace('<beat-type>8</beat-type>', '<beat-type>3</beat-type>'), dom), {
    beats: 3,
    beatType: 4,
  });
  assert.deepEqual(readInitialMeter(bare.replace(/<time>.*?<\/time>/, ''), dom), { beats: 4, beatType: 4 });
});

test('sourcePartName returns the raw part-name or undefined when empty or missing', () => {
  assert.equal(sourcePartName(bare, 'P1', dom), 'Voice 1');
  assert.equal(sourcePartName(bare, 'P2', dom), undefined);
  assert.equal(sourcePartName(bare, 'P9', dom), undefined);
});

test('score helpers derive labels, measure position and practice summary', async () => {
  const score = await readScore(bare);
  assert.equal(pitchName(60), 'C4');
  assert.equal(pitchName(61), 'C♯4');
  assert.equal(pitchName(0), 'C-1');
  assert.equal(measureIndexAt(null, 10), 0);
  assert.equal(measureIndexAt(score, 0), 0);
  const second = score.measures[1].startBeat;
  // Just before a repeat jump, the following written measure may never be played.
  assert.equal(measureIndexAt(score, second - 0.0005), 0);
  assert.equal(measureIndexAt(score, second), 1);
  assert.equal(measureIndexAt(score, second - 0.01), 0);
  const note = score.parts[0].notes[1];
  assert.equal(noteLabel(score, note), 'D4 · Part 1 · beat 1');

  const [p1, p2] = score.parts.map((part) => part.id);
  assert.deepEqual(effectiveMutedParts(score, p1, []), [p2]);
  assert.deepEqual(effectiveMutedParts(score, null, [p2]), [p2]);
  const base = { score, solo: null, muted: [], loop: false, loopStart: 1, loopEnd: 2, transpose: 0 };
  assert.deepEqual(practiceSummary(base), { text: 'All parts · Full score · Original key', allPartsMuted: false });
  assert.equal(
    practiceSummary({ ...base, muted: [p2], loop: true, transpose: 2 }).text,
    'Muted: 1 · Loop measures 1 to 2 · Transposition (semitones): +2',
  );
  assert.equal(practiceSummary({ ...base, muted: [p1, p2] }).allPartsMuted, true);
  assert.equal(practiceSummary({ ...base, muted: [p1, p2], solo: p1 }).allPartsMuted, false);
  assert.equal(practiceSummary({ ...base, score: null }).text, 'All parts · Full score · Original key');
});

test('tempo presets and export filenames', () => {
  assert.deepEqual(tempoPresets(null), { baseTempo: 100, slowTempo: 75, fullTempo: 100 });
  const score = { tempo: 300 } as NonNullable<Parameters<typeof tempoPresets>[0]>;
  assert.deepEqual(tempoPresets(score), { baseTempo: 300, slowTempo: 225, fullTempo: 300 });
  assert.deepEqual(tempoPresets({ ...score, tempo: 24 }), { baseTempo: 24, slowTempo: 20, fullTempo: 24 });
  assert.equal(musicXmlFilename('a/b:c*?"<>|d'), 'a_b_c______d.musicxml');
  assert.equal(musicXmlFilename('Study', -2), 'Study - -2 semitones.musicxml');
  const longName = musicXmlFilename('合唱🎼'.repeat(200), 1);
  assert.ok(Buffer.byteLength(longName) <= 180);
  assert.match(longName, /… - \+1 semitone\.musicxml$/);
});

test('practice names preserve the mix and range with long or unsafe score metadata', async () => {
  const score = await readScore(bare);
  const options = { tempo: 90, transpose: -2, mutedParts: [score.parts[1].id], measureRange: { start: 2, end: 2 } };
  const title = 'NUL.' + '合唱🎼'.repeat(110) + '/?\u0001';
  const parts = [{ ...score.parts[0], name: 'Al/to\\:*?"<>|\n\u202E' }, score.parts[1]];
  const result = describePracticeExport({ ...score, title, parts }, options);
  const filename = `${result.filename}.wav`;
  assert.ok(Buffer.byteLength(filename) <= 180);
  assert.ok(filename.startsWith('_NUL.'));
  assert.ok(!/[\\/:*?"<>|\p{Cc}\p{Bidi_Control}\uFFFD]/u.test(filename));
  assert.match(filename, /… - Al_to_+ - 90 BPM - -2 semitones - m 2\.wav$/);
  assert.ok(result.preview.includes(title));
  assert.ok(result.preview.endsWith('90 BPM · Measure 2 · -2 semitones'));
  assert.equal(
    describePracticeExport({ ...score, title: ' ... ', parts }, options).filename.startsWith('Untitled score'),
    true,
  );
});

test('a practice download names the starting speed of the selected passage, not the opening of the score', async () => {
  const score = await readScore(bare);
  const mapped = { ...score, tempo: 120, measures: score.measures.map((m, i) => ({ ...m, tempo: i ? 60 : 120 })) };
  const options = { tempo: 90, transpose: 0, mutedParts: [] };
  assert.match(describePracticeExport(mapped, options).preview, /Starts at 90 BPM/);
  const excerpt = describePracticeExport(mapped, { ...options, measureRange: { start: 2, end: 2 } });
  assert.match(excerpt.preview, /Starts at 45 BPM/);
  assert.match(excerpt.filename, /Starts at 45 BPM/);
});

test('written pitch labels use explicit MusicXML data, not key signatures or unsupported signs', async () => {
  const score = await readScore(
    bare
      .replace('<divisions>1</divisions>', '<divisions>1</divisions><key><fifths>-3</fifths></key>')
      .replace(
        '<note id="n1"><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration></note>',
        [
          '<pitch><step>E</step><octave>4</octave></pitch><duration>1</duration>',
          '<pitch><step>D</step><alter>2</alter><octave>4</octave></pitch><duration>1</duration>',
          '<pitch><step>E</step><alter>-2</alter><octave>4</octave></pitch><duration>1</duration>',
          '<pitch><step>F</step><alter>0.5</alter><octave>4</octave></pitch><duration>1</duration><accidental>other</accidental>',
          '<pitch><step>C</step></pitch><duration>1</duration>',
        ]
          .map((body) => `<note>${body}</note>`)
          .join(''),
      ),
  );
  const notes = score.parts[0].notes;
  assert.deepEqual(notes.map(writtenNoteName), ['E4', 'D𝄪4', 'E𝄫4', 'F4 (+0.5)', 'MIDI 60', 'D4']);
  assert.deepEqual(
    notes.map((note) => note.midi),
    [64, 64, 62, 66, 60, 62],
  );
});
