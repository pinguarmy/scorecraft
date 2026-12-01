import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { readScore, updateNoteXml } from '../../src/music';
import { setLocale } from '../../src/i18n/runtime';
import { isPercussionNote, noteLabel, percussionName } from '../../src/app/score-helpers';

afterEach(() => setLocale('en'));

// Public synthetic score: a pitched C2/D2 bass line beside a kick (key 36) and snare (key 38).
// The drum notes have display pitches that look like F4 and C5, and the MIDI keys 36 and 38
// are the same numbers as the pitched C2 and D2, so only the percussion tag tells them apart.
const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list>
<score-part id="B"><part-name>Bass</part-name></score-part>
<score-part id="D"><part-name>Drums</part-name>
<midi-instrument id="D-K"><midi-unpitched>37</midi-unpitched></midi-instrument>
<midi-instrument id="D-S"><midi-unpitched>39</midi-unpitched></midi-instrument></score-part></part-list>
<part id="B"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>C</step><octave>2</octave></pitch><duration>1</duration></note>
<note><pitch><step>D</step><octave>2</octave></pitch><duration>1</duration></note>
<note><rest/><duration>2</duration></note></measure></part>
<part id="D"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><instrument id="D-K"/></note>
<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><instrument id="D-S"/></note>
<note><rest/><duration>2</duration></note></measure></part></score-partwise>`;

test('mapped percussion is identified by its tag, not by a pitch that shares its MIDI number', async () => {
  const score = await readScore(xml);
  const [bass, drums] = score.parts;
  assert.deepEqual(
    bass.notes.map((n) => [n.midi, isPercussionNote(n)]),
    [
      [36, false],
      [38, false],
    ],
  );
  assert.deepEqual(
    drums.notes.map((n) => [n.midi, n.percussion, isPercussionNote(n)]),
    [
      [36, 36, true],
      [38, 38, true],
    ],
  );
});

test('dropdown labels name percussion by MIDI key in English and Chinese and keep pitch names for pitched notes', async () => {
  const score = await readScore(xml);
  const [bass, drums] = score.parts;
  assert.equal(noteLabel(score, bass.notes[0]), 'C2 · Bass · beat 1');
  assert.equal(noteLabel(score, bass.notes[1]), 'D2 · Bass · beat 2');
  assert.equal(noteLabel(score, drums.notes[0]), 'Percussion key 36 · Drums · beat 1');
  assert.equal(noteLabel(score, drums.notes[1]), 'Percussion key 38 · Drums · beat 2');
  setLocale('zh-CN');
  assert.equal(percussionName(36), '打击乐 MIDI 键 36');
  assert.equal(noteLabel(score, drums.notes[0]), '打击乐 MIDI 键 36 · Drums · 第 1 拍');
  assert.equal(noteLabel(score, bass.notes[0]), 'C2 · 男低音（Bass） · 第 1 拍');
});

test('pitched notes in the same piece still update, and only the chosen pitch changes', async () => {
  const score = await readScore(xml);
  const c2 = score.parts[0].notes[0];
  const updated = await readScore(updateNoteXml(score.xml, c2.id, 40));
  assert.deepEqual(
    updated.parts[0].notes.map((n) => n.midi),
    [40, 38],
  );
  assert.deepEqual(
    updated.parts[1].notes.map((n) => [n.midi, n.percussion]),
    [
      [36, 36],
      [38, 38],
    ],
  );
});

test('the engine refuses a pitch edit on a percussion note and leaves the XML as it was', async () => {
  const score = await readScore(xml);
  const kick = score.parts[1].notes[0];
  const before = score.xml;
  assert.throws(() => updateNoteXml(score.xml, kick.id, 40), /Note not found/);
  assert.equal(score.xml, before);
});
