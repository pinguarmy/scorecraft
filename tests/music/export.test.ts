import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { exportMidi, scoreToWav, type ExportOptions } from '../../src/music/export';
import { readScore, transposeXml } from '../../src/music';
import type { Score } from '../../src/music/types';
import type { InstrumentId } from '../../src/music/instruments';
import { PIANO_RELEASE_SECONDS } from '../../src/music/piano';
import { after } from 'node:test';
import { installTestOfflinePcm, TestOfflineContext } from './helpers/offline-pcm';
const restoreOfflinePcm = installTestOfflinePcm();
after(restoreOfflinePcm);

function createMockScore(overrides?: Partial<Score>): Score {
  return {
    title: 'Test Piece',
    composer: 'Test Composer',
    tempo: 120,
    beatsPerMeasure: 4,
    measures: [
      { number: 1, startBeat: 0, duration: 4 },
      { number: 2, startBeat: 4, duration: 4 },
    ],
    totalBeats: 8,
    warnings: [],
    xml: '<score-partwise></score-partwise>',
    parts: [
      {
        id: 'P1-staff1',
        name: 'Piano Treble',
        instrument: 0,
        notes: [
          { id: 'p0-m0-n0', partId: 'P1-staff1', measure: 1, beat: 0, duration: 1, midi: 60, velocity: 80 },
          { id: 'p0-m0-n1', partId: 'P1-staff1', measure: 1, beat: 1, duration: 1, midi: 62, velocity: 80 },
          { id: 'p0-m0-n2', partId: 'P1-staff1', measure: 1, beat: 2, duration: 2, midi: 64, velocity: 80 },
        ],
      },
      {
        id: 'P1-staff2',
        name: 'Piano Bass',
        instrument: 0,
        notes: [{ id: 'p0-m0-n3', partId: 'P1-staff2', measure: 1, beat: 0, duration: 4, midi: 48, velocity: 70 }],
      },
    ],
    ...overrides,
  };
}

test('zero velocity emits neither MIDI note-on nor note-off and preserves neighboring same-pitch notes and end time', () => {
  const base = createMockScore();
  const score = {
    ...base,
    parts: [
      {
        ...base.parts[0],
        notes: [
          { ...base.parts[0].notes[0], beat: 0, duration: 4, midi: 60, velocity: 80 },
          { ...base.parts[0].notes[0], id: 'silent', beat: 1, duration: 1, midi: 60, velocity: 0 },
          { ...base.parts[0].notes[0], id: 'next', beat: 4, duration: 1, midi: 62, velocity: 90 },
        ],
      },
    ],
  };
  const bytes = exportMidi(score);
  const view = new DataView(bytes.buffer);
  let offset = 14;
  const notes: number[][] = [];
  const ends: number[] = [];
  const programs: number[] = [];
  let tempos = 0;
  const variable = () => {
    let n = 0,
      b;
    do {
      b = bytes[offset++];
      n = n * 128 + (b & 127);
    } while (b & 128);
    return n;
  };
  for (let track = 0; track < view.getUint16(10); track++) {
    const end = offset + 8 + view.getUint32(offset + 4);
    offset += 8;
    let tick = 0;
    while (offset < end) {
      tick += variable();
      const status = bytes[offset++];
      if (status === 255) {
        const meta = bytes[offset++],
          length = variable();
        if (meta === 47) ends.push(tick);
        if (meta === 81) tempos++;
        offset += length;
      } else if ((status & 240) === 192) programs.push(bytes[offset++]);
      else {
        notes.push([tick, status & 240, bytes[offset], bytes[offset + 1]]);
        offset += 2;
      }
    }
  }
  assert.deepEqual(notes, [
    [0, 144, 60, 80],
    [1920, 128, 60, 0],
    [1920, 144, 62, 90],
    [2400, 128, 62, 0],
  ]);
  assert.deepEqual(ends, [3840, 3840]);
  assert.equal(programs.length, 1);
  assert.equal(tempos, 1);
});

describe('exportMidi', () => {
  test('creates a valid MIDI format 1 header and chunks', () => {
    const score = createMockScore();
    const midi = exportMidi(score);

    assert.ok(midi instanceof Uint8Array, 'MIDI output should be Uint8Array');
    assert.ok(midi.length > 20, 'MIDI output should have reasonable length');

    // MThd header: 'MThd' (0x4d 0x54 0x68 0x64)
    assert.strictEqual(midi[0], 0x4d);
    assert.strictEqual(midi[1], 0x54);
    assert.strictEqual(midi[2], 0x68);
    assert.strictEqual(midi[3], 0x64);

    const view = new DataView(midi.buffer, midi.byteOffset, midi.byteLength);
    const headerLen = view.getUint32(4);
    assert.strictEqual(headerLen, 6);

    const format = view.getUint16(8);
    assert.strictEqual(format, 1, 'Standard format 1 multi-track MIDI');

    const numTracks = view.getUint16(10);
    // 1 Conductor track + 2 part tracks = 3 tracks
    assert.strictEqual(numTracks, 3);

    const division = view.getUint16(12);
    assert.strictEqual(division, 480);
  });

  test('respects transpose option and clamps to 0-127', () => {
    const score = createMockScore({
      parts: [
        {
          id: 'P1',
          name: 'High Note Part',
          instrument: 0,
          notes: [
            { id: 'n1', partId: 'P1', measure: 1, beat: 0, duration: 1, midi: 125, velocity: 90 },
            { id: 'n2', partId: 'P1', measure: 1, beat: 1, duration: 1, midi: 2, velocity: 90 },
          ],
        },
      ],
    });

    const transposedUp = exportMidi(score, { transpose: 5 });
    // Note 125 + 5 = 130 -> clamped to 127
    // Let's verify bytes contain 127 (0x7F)
    assert.ok(Array.from(transposedUp).includes(127));

    const transposedDown = exportMidi(score, { transpose: -10 });
    // Note 2 - 10 = -8 -> clamped to 0
    assert.ok(Array.from(transposedDown).includes(0));
  });

  test('mutes specified part IDs (including virtual staff parts)', () => {
    const score = createMockScore();
    const mutedMidi = exportMidi(score, { mutedParts: ['P1-staff1'] });

    // P1-staff1 has notes 60, 62, 64. P1-staff2 only has note 48.
    // If P1-staff1 is muted, notes 60, 62, 64 should NOT appear as Note-On (0x90/0x91) events.
    // Let's inspect Note-On events:
    let foundTrebleNotes = false;
    let foundBassNote = false;

    for (let i = 0; i < mutedMidi.length - 2; i++) {
      const status = mutedMidi[i];
      if ((status & 0xf0) === 0x90) {
        const pitch = mutedMidi[i + 1];
        if (pitch === 60 || pitch === 62 || pitch === 64) {
          foundTrebleNotes = true;
        }
        if (pitch === 48) {
          foundBassNote = true;
        }
      }
    }

    assert.strictEqual(foundTrebleNotes, false, 'Muted part notes should not appear in MIDI');
    assert.strictEqual(foundBassNote, true, 'Unmuted part notes should appear in MIDI');
  });

  test('overrides tempo when provided in options', () => {
    const score = createMockScore({ tempo: 100 });
    const midi = exportMidi(score, { tempo: 150 });
    // 150 bpm -> 60_000_000 / 150 = 400,000 us = 0x061A80
    // Meta event Tempo: 0xFF 0x51 0x03 0x06 0x1A 0x80
    let foundTempo = false;
    for (let i = 0; i < midi.length - 5; i++) {
      if (
        midi[i] === 0xff &&
        midi[i + 1] === 0x51 &&
        midi[i + 2] === 0x03 &&
        midi[i + 3] === 0x06 &&
        midi[i + 4] === 0x1a &&
        midi[i + 5] === 0x80
      ) {
        foundTempo = true;
        break;
      }
    }
    assert.ok(foundTempo, 'Custom tempo should be encoded into conductor track');
  });
});

function readConductor(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(new TextDecoder().decode(bytes.subarray(14, 18)), 'MTrk');
  const trackEnd = 22 + view.getUint32(18);
  let offset = 22;
  let tick = 0;
  const events: { tick: number; type: number; data: number[] }[] = [];
  function readVlq() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      assert.ok(offset < trackEnd);
      const byte = bytes[offset++];
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
    assert.fail('Invalid MIDI variable-length quantity');
  }
  while (offset < trackEnd) {
    tick += readVlq();
    assert.equal(bytes[offset++], 0xff);
    const type = bytes[offset++];
    const length = readVlq();
    assert.ok(offset + length <= trackEnd);
    events.push({ tick, type, data: Array.from(bytes.subarray(offset, offset + length)) });
    offset += length;
  }
  return { events, partTracks: bytes.subarray(trackEnd) };
}

const time = (numerator: string | number, denominator: number) =>
  `<time><beats>${numerator}</beats><beat-type>${denominator}</beat-type></time>`;
const attributes = (meter: string) => `<attributes>${meter}</attributes>`;
const note = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>';
const measure = (number: number, before = '', after = '', implicit = false) =>
  `<measure number="${number}"${implicit ? ' implicit="yes"' : ''}>${before}${note}${after}</measure>`;
const scoreXml = (...parts: string[]) =>
  `<score-partwise><part-list>${parts
    .map((_, index) => `<score-part id="P${index}"><part-name>Piano</part-name></score-part>`)
    .join(
      '',
    )}</part-list>${parts.map((measures, index) => `<part id="P${index}">${measures}</part>`).join('')}</score-partwise>`;
const timeSignature = (tick: number, numerator: number, denominatorPower: number, clocks = 24) => ({
  tick,
  type: 0x58,
  data: [numerator, denominatorPower, clocks, 8],
});
const metersIn = (score: Score, options?: ExportOptions) =>
  readConductor(exportMidi(score, options)).events.filter((event) => event.type === 0x58);

test('explicit meters produce conductor events without changing tempo, end time or any part track', async () => {
  const measures = [
    measure(1, attributes(time(3, 4)), '', true),
    measure(2),
    measure(3, attributes(time(6, 8))),
    measure(4, attributes(time(6, 8))),
    measure(5, attributes(time(4, 4))),
  ].join('');
  const score = await readScore(scoreXml(measures, measures));
  const unmarked = { ...score, measures: score.measures.map((measure) => ({ ...measure, meter: undefined })) };
  const options = { tempo: 150, transpose: 2, mutedParts: ['P1'] };
  const baseline = readConductor(exportMidi(unmarked, options));
  const result = readConductor(exportMidi(score, options));
  assert.deepEqual(
    result.events.filter((event) => event.type === 0x58),
    [timeSignature(0, 3, 2), timeSignature(1920, 6, 3, 36), timeSignature(4800, 4, 2)],
  );
  assert.deepEqual(
    result.events.filter((event) => event.type !== 0x58),
    baseline.events,
  );
  assert.deepEqual(result.partTracks, baseline.partTracks);
  assert.deepEqual(result.events.at(-1), { tick: 6720, type: 0x2f, data: [] });
  assert.deepEqual(metersIn(score, { measureRange: { start: 4, end: 5 } }), [
    timeSignature(0, 6, 3, 36),
    timeSignature(1440, 4, 2),
  ]);
});

test('expanded repeats restore each source measure meter; an excerpt uses written order', async () => {
  const left = '<barline location="left"><repeat direction="forward"/></barline>';
  const right = '<barline location="right"><repeat direction="backward"/></barline>';
  const score = await readScore(
    scoreXml(
      measure(1, attributes(time(3, 4))) + measure(2, left) + measure(3, attributes(time(6, 8)), right) + measure(4),
    ),
  );
  assert.equal(score.playback?.expanded, true);
  assert.deepEqual(metersIn(score), [
    timeSignature(0, 3, 2),
    timeSignature(2880, 6, 3, 36),
    timeSignature(4320, 3, 2),
    timeSignature(5760, 6, 3, 36),
  ]);
  assert.deepEqual(metersIn(score, { followRepeats: false }), [timeSignature(0, 3, 2), timeSignature(2880, 6, 3, 36)]);
  assert.deepEqual(metersIn(score, { measureRange: { start: 2, end: 3 } }), [
    timeSignature(0, 3, 2),
    timeSignature(1440, 6, 3, 36),
  ]);
});

test('a missing starting meter stays unmarked, and explicit 4/4 can start later', async () => {
  const score = await readScore(scoreXml(measure(1) + measure(2, attributes(time(4, 4)))));
  assert.deepEqual(metersIn(score), [timeSignature(1920, 4, 2)]);
  assert.deepEqual(metersIn(score, { measureRange: { start: 1, end: 1 } }), []);
});

test('conflicting or missing part meters do not claim a global meter', async () => {
  const threeFour = measure(1, attributes(time(3, 4)));
  for (const other of [measure(1, attributes(time(6, 8))), measure(1)]) {
    const score = await readScore(scoreXml(threeFour, other));
    assert.deepEqual(metersIn(score), []);
    assert.deepEqual(metersIn(score, { mutedParts: ['P1'] }), []);
  }
});

test('unsupported meter inside an export omits the map, but does not affect a separate supported excerpt', async () => {
  const unsupported = [
    attributes(time('2+3', 8)),
    attributes('<time><beats>2</beats><beat-type>4</beat-type><beats>3</beats><beat-type>8</beat-type></time>'),
    attributes('<time><senza-misura/></time>'),
    attributes('<time number="1"><beats>6</beats><beat-type>8</beat-type></time>'),
    attributes(time(5, 3)),
    attributes(time(256, 32)),
  ];
  for (const marking of unsupported) {
    const score = await readScore(
      scoreXml(
        measure(1, attributes(time(3, 4))) + measure(2, marking) + measure(3) + measure(4, attributes(time(6, 8))),
      ),
    );
    assert.deepEqual(metersIn(score), [], marking);
    assert.deepEqual(metersIn(score, { measureRange: { start: 3, end: 3 } }), [], marking);
    assert.deepEqual(metersIn(score, { measureRange: { start: 4, end: 4 } }), [timeSignature(0, 6, 3, 36)], marking);
  }
  const midMeasure = await readScore(scoreXml(measure(1, '', attributes(time(6, 8))) + measure(2)));
  assert.deepEqual(metersIn(midMeasure), []);
});

const key = (fifths: number | string, mode = 'major') => `<key><fifths>${fifths}</fifths><mode>${mode}</mode></key>`;
const keySignature = (tick: number, fifths: number, minor = false) => ({
  tick,
  type: 0x59,
  data: [fifths & 255, +minor],
});
const keysIn = (score: Score, options?: ExportOptions) =>
  readConductor(exportMidi(score, options)).events.filter((event) => event.type === 0x59);

// A tied C crosses the tempo change, followed by D and a measure of silence.
const writtenTempoXml = scoreXml(`
  <measure number="1">
    <attributes><divisions>1</divisions>${key(0)}${time(4, 4)}</attributes>
    <barline location="left"><repeat direction="forward"/></barline>
    <direction><sound tempo="120"/></direction>
    <note><rest/><duration>3</duration></note>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><tie type="start"/></note>
  </measure>
  <measure number="2">
    <attributes>${key(1)}${time(3, 4)}</attributes>
    <direction><sound tempo="60"/></direction>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/></note>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>
    <barline location="right"><repeat direction="backward"/></barline>
  </measure>
  <measure number="3"><note><rest/><duration>3</duration></note></measure>
`);

const conductorTempos = (events: ReturnType<typeof readConductor>['events']) =>
  events
    .filter(({ type }) => type === 0x51)
    .map(({ tick, data }) => {
      assert.equal(data.length, 3);
      return [tick, (data[0] << 16) | (data[1] << 8) | data[2]];
    });

test('MIDI orders written tempos with the meter and key, restoring them when repeats jump back', async () => {
  const score = await readScore(writtenTempoXml);
  const original = structuredClone(score);
  const result = readConductor(exportMidi(score));
  assert.deepEqual(conductorTempos(result.events), [
    [0, 500_000],
    [1920, 1_000_000],
    [3360, 500_000],
    [5280, 1_000_000],
  ]);
  for (const tick of [0, 1920, 3360, 5280]) {
    assert.deepEqual(
      result.events.filter((event) => event.tick === tick && event.type !== 3).map(({ type }) => type),
      [0x51, 0x58, 0x59],
    );
  }
  assert.deepEqual(result.events.at(-1), { tick: 8160, type: 0x2f, data: [] });
  const unmarked = { ...score, measures: score.measures.map((measure) => ({ ...measure, tempo: undefined })) };
  assert.deepEqual(result.partTracks, readConductor(exportMidi(unmarked)).partTracks);
  assert.deepEqual(score, original, 'export leaves the source notes, measures and XML unchanged');
});

test('MIDI scales the written BPMs and starts an excerpt at the inherited speed', async () => {
  const score = await readScore(writtenTempoXml);
  const written = readConductor(exportMidi(score, { tempo: 60, followRepeats: false }));
  assert.deepEqual(conductorTempos(written.events), [
    [0, 1_000_000],
    [1920, 2_000_000],
  ]);
  assert.deepEqual(written.events.at(-1), { tick: 4800, type: 0x2f, data: [] });
  const excerpt = readConductor(exportMidi(score, { tempo: 60, measureRange: { start: 3, end: 3 } }));
  assert.deepEqual(conductorTempos(excerpt.events), [[0, 2_000_000]]);
  assert.deepEqual(excerpt.events.at(-1), { tick: 1440, type: 0x2f, data: [] });
});

test('WAV places attacks and note releases across the tempo change and includes the written silence', async () => {
  const score = await readScore(writtenTempoXml);
  const wav = await scoreToWav(score, { followRepeats: false });
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const sampleRate = view.getUint32(24, true);
  const frameCount = view.getUint32(40, true) / 4;
  assert.equal(sampleRate, 44100);
  assert.equal(frameCount, 8.5 * sampleRate); // 4 beats at 120 + 6 at 60 + the half-second tail.
  assert.equal(wav.length, 44 + frameCount * 4);
  const context = TestOfflineContext.contexts.at(-1)!;
  assert.deepEqual(
    context.sources.map((source) => [source.at, source.until]),
    [
      [1.5, 4 + PIANO_RELEASE_SECONDS], // The tied quarter + half note adds 0.5 + 2 seconds.
      [4, 5 + PIANO_RELEASE_SECONDS],
    ],
  );
  for (const onset of [1.5, 4]) {
    const frame: number = onset * sampleRate;
    assert.equal(view.getInt16(44 + (frame - 1) * 4, true), 0);
    assert.notEqual(view.getInt16(44 + frame * 4, true), 0);
  }
  assert.ok(wav.subarray(44 + 5.5 * sampleRate * 4).every((byte) => byte === 0));

  const repeated = await scoreToWav(score);
  assert.equal(repeated.length, 44 + 13.5 * sampleRate * 4);
  assert.deepEqual(
    TestOfflineContext.contexts.at(-1)!.sources.map((source) => source.at),
    [1.5, 4, 6.5, 9],
  );

  const excerpt = await scoreToWav(score, { tempo: 60, measureRange: { start: 3, end: 3 } });
  assert.equal(excerpt.length, 44 + 6.5 * sampleRate * 4); // 3 beats at the inherited half-speed 30 BPM + tail.
  assert.ok(excerpt.subarray(44).every((byte) => byte === 0));
});

for (const [name, marking, expected] of [
  ['E-flat major', key(-3), keySignature(0, -3)],
  ['A minor', key(0, 'minor'), keySignature(0, 0, true)],
] as const) {
  test(`explicit ${name} writes a conductor key signature`, async () => {
    const score = await readScore(scoreXml(measure(1, attributes(marking))));
    assert.deepEqual(keysIn(score), [expected]);
  });
}

const cFlat = (octave: number) => `<pitch><step>C</step><alter>-1</alter><octave>${octave}</octave></pitch>`;
const gFlat = key(-6);
const gFlatScore = scoreXml(
  measure(1, attributes(gFlat)).replace('<pitch><step>C</step><octave>4</octave></pitch>', cFlat(4)),
);

test('octave practice shifts keep the G-flat major MIDI key spelling', async () => {
  const score = await readScore(gFlatScore);
  for (const transpose of [12, -12, 24, -24]) {
    assert.deepEqual(keysIn(score, { transpose }), [keySignature(0, -6)]);
  }
});

test('octave MusicXML shifts keep key, pitch and explicit accidental spelling', async () => {
  const harmony =
    '<harmony><root><root-step>G</root-step><root-alter>-1</root-alter></root><kind>major</kind><bass><bass-step>C</bass-step><bass-alter>-1</bass-alter></bass></harmony>';
  const accidental = '<accidental cautionary="yes">flat</accidental>';
  const source = gFlatScore.replace('<note>', `${harmony}<note>`).replace('</note>', `${accidental}</note>`);
  for (const shift of [12, -12]) {
    const xml = transposeXml(source, shift);
    assert.ok(xml.includes(gFlat));
    assert.ok(xml.includes(cFlat(4 + shift / 12)));
    assert.ok(xml.includes(accidental));
    assert.ok(xml.includes(harmony));
    assert.equal((await readScore(xml)).parts[0].notes[0].midi, 59 + shift);
  }
});

test('octave MusicXML shifts still clamp notes past the MIDI pitch bounds', async () => {
  for (const [octave, shift, expected] of [
    [0, -12, 0],
    [9, 12, 127],
  ]) {
    const xml = transposeXml(gFlatScore.replace(cFlat(4), cFlat(octave)), shift);
    assert.ok(xml.includes(gFlat));
    assert.equal((await readScore(xml)).parts[0].notes[0].midi, expected);
    assert.ok(!xml.includes(cFlat(octave + shift / 12)));
  }
});

test('octave MusicXML shifts respell only where keeping the letter would require an invalid octave', async () => {
  // B-sharp -1 is MIDI 12, but MusicXML octaves start at 0. C0 is the same pitch.
  const source = gFlatScore
    .replace(gFlat, key(7))
    .replace(cFlat(4), '<pitch><step>B</step><alter>1</alter><octave>0</octave></pitch>');
  const xml = transposeXml(source, -12);
  assert.ok(xml.includes('<pitch><step>C</step><octave>0</octave></pitch>'));
  assert.equal((await readScore(xml)).parts[0].notes[0].midi, 12);
});

test('key changes share the meter timeline without changing any part track', async () => {
  const measures =
    measure(1, attributes(key(-3) + time(3, 4)), '', true) +
    measure(2) +
    measure(3, attributes(key(0, 'minor') + time(6, 8))) +
    measure(4, attributes(key(0, 'minor')));
  const score = await readScore(scoreXml(measures, measures));
  const unmarked = measures.replaceAll(/<key>.*?<\/key>/g, '');
  const baseline = await readScore(scoreXml(unmarked, unmarked));
  const options = { transpose: 1, mutedParts: ['P1'] };
  const { events, partTracks } = readConductor(exportMidi(score, options));
  const withoutKey = readConductor(exportMidi(baseline, options));
  assert.deepEqual(
    events.filter((event) => event.type === 0x58 || event.type === 0x59),
    [
      timeSignature(0, 3, 2),
      keySignature(0, 4), // E major
      timeSignature(1920, 6, 3, 36),
      keySignature(1920, -5, true), // B-flat minor
    ],
  );
  assert.deepEqual(
    events.filter((event) => event.type !== 0x59),
    withoutKey.events,
  );
  assert.deepEqual(partTracks, withoutKey.partTracks);
  assert.deepEqual(keysIn(score, { measureRange: { start: 2, end: 4 }, transpose: -1 }), [
    keySignature(0, 2), // D major
    keySignature(1440, 5, true), // G-sharp minor
  ]);
  assert.deepEqual(keysIn(score, { transpose: Number.MAX_VALUE }), []);
});

test('expanded repeats restore the key at a return while excerpts use written order', async () => {
  const left = '<barline location="left"><repeat direction="forward"/></barline>';
  const right = '<barline location="right"><repeat direction="backward"/></barline>';
  const score = await readScore(
    scoreXml(measure(1, attributes(key(-3))) + measure(2, left) + measure(3, attributes(key(0, 'minor')), right)),
  );
  assert.equal(score.playback?.expanded, true);
  assert.deepEqual(keysIn(score), [
    keySignature(0, -3),
    keySignature(3840, 0, true),
    keySignature(5760, -3),
    keySignature(7680, 0, true),
  ]);
  assert.deepEqual(keysIn(score, { followRepeats: false }), [keySignature(0, -3), keySignature(3840, 0, true)]);
  assert.deepEqual(keysIn(score, { measureRange: { start: 2, end: 3 } }), [
    keySignature(0, -3),
    keySignature(1920, 0, true),
  ]);
});

test('MIDI leaves unknown or conflicting keys unmarked', async () => {
  const initial = measure(1, attributes(key(-3)));
  for (const other of [measure(1), measure(1, attributes(key(-3, 'minor'))), measure(1, attributes(key(0)))]) {
    const score = await readScore(scoreXml(initial, other));
    assert.deepEqual(keysIn(score, { mutedParts: ['P1'] }), []);
  }
  const unmarkedStart = await readScore(scoreXml(measure(1) + measure(2, attributes(key('+7')))));
  assert.deepEqual(keysIn(unmarkedStart), [keySignature(1920, 7)]);

  for (const unsupported of [
    '<key><fifths>0</fifths></key>',
    '<key><key-step>D</key-step><key-alter>-0.5</key-alter></key>',
    '<key number="1"><fifths>0</fifths><mode>major</mode></key>',
    key(0, 'dorian'),
    key(8),
    key(-8),
    key('1.5'),
    key('0x0'),
    key(0) + key(0),
  ]) {
    const score = await readScore(
      scoreXml(initial + measure(2, attributes(unsupported)) + measure(3) + measure(4, attributes(key(0)))),
    );
    assert.deepEqual(keysIn(score), [], unsupported);
    assert.deepEqual(keysIn(score, { measureRange: { start: 3, end: 3 } }), [], unsupported);
    assert.deepEqual(keysIn(score, { measureRange: { start: 4, end: 4 } }), [keySignature(0, 0)]);
  }
  const midMeasure = await readScore(scoreXml(initial + measure(2, '', attributes(key(0))) + measure(3)));
  assert.deepEqual(keysIn(midMeasure), []);
});

test('transposing parts must agree on an exactly spelled concert key', async () => {
  const concert = measure(1, attributes(key(-3)));
  const clarinetInterval = '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>';
  const clarinet = measure(1, attributes(key(-1) + clarinetInterval)); // Written F major, sounding E-flat major
  const score = await readScore(scoreXml(concert, clarinet));
  assert.deepEqual(keysIn(score), [keySignature(0, -3)]);
  assert.deepEqual(keysIn(score, { transpose: 1 }), [keySignature(0, 4)]);
  assert.equal(score.parts[1].notes[0].soundingMidi, 58);

  const changes = await readScore(
    scoreXml(clarinet + measure(2, attributes('<transpose><chromatic>0</chromatic></transpose>'))),
  );
  assert.deepEqual(keysIn(changes), [keySignature(0, -3), keySignature(1920, -1)]);
  const octave = await readScore(
    scoreXml(
      measure(
        1,
        attributes(key(-7) + '<transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>'),
      ),
    ),
  );
  assert.deepEqual(keysIn(octave), [keySignature(0, -7)]);
  for (const ambiguous of [
    scoreXml(concert, measure(1, attributes(key(-3) + clarinetInterval))),
    scoreXml(measure(1, attributes(key(-7) + clarinetInterval))), // A transposed spelling beyond seven flats
    scoreXml(measure(1, attributes(key(-1) + '<transpose><chromatic>-2</chromatic></transpose>'))),
    scoreXml(measure(1, attributes(key(-1) + '<transpose number="1"><chromatic>-2</chromatic></transpose>'))),
  ]) {
    assert.deepEqual(keysIn(await readScore(ambiguous)), []);
  }
});

test('large MIDI tracks avoid function argument limits and retain exact note timing', () => {
  const score = createMockScore({
    totalBeats: 20000,
    parts: [
      {
        id: 'big',
        name: 'big',
        instrument: 0,
        notes: Array.from({ length: 20000 }, (_, i) => ({
          id: `n${i}`,
          partId: 'big',
          measure: 1,
          beat: i,
          duration: 0.5,
          midi: 60,
          velocity: 80,
        })),
      },
    ],
  });
  const midi = exportMidi(score);
  const view = new DataView(midi.buffer, midi.byteOffset, midi.byteLength);
  let offset = 14;
  const messages: { tick: number; status: number; data: number[] }[] = [];
  for (let track = 0; track < view.getUint16(10); track++) {
    assert.equal(new TextDecoder().decode(midi.subarray(offset, offset + 4)), 'MTrk');
    const end = offset + 8 + view.getUint32(offset + 4);
    offset += 8;
    let tick = 0;
    const variable = () => {
      let n = 0;
      let b: number;
      do {
        b = midi[offset++];
        n = n * 128 + (b & 127);
      } while (b & 128);
      return n;
    };
    while (offset < end) {
      tick += variable();
      const status = midi[offset++];
      if (status === 0xff) {
        const type = midi[offset++];
        const length = variable();
        assert.notEqual(type, 0x58, 'do not invent meter denominator absent from Score');
        offset += length;
      } else {
        const count = (status & 0xf0) === 0xc0 ? 1 : 2;
        const data = Array.from(midi.subarray(offset, offset + count));
        offset += count;
        messages.push({ tick, status, data });
      }
    }
    assert.equal(offset, end);
  }
  const ons = messages.filter((m) => (m.status & 0xf0) === 0x90);
  const offs = messages.filter((m) => (m.status & 0xf0) === 0x80);
  assert.equal(ons.length, 20000);
  assert.equal(offs.length, 20000);
  assert.equal(ons[19999].tick, 19999 * 480);
  assert.equal(offs[19999].tick, 19999 * 480 + 240);
  assert.deepEqual(ons[0].data, [60, 80]);
});

describe('scoreToWav', () => {
  test('creates a valid sampled-path PCM16 stereo 44100Hz RIFF WAVE header with test PCM', async () => {
    const score = createMockScore();
    const wav = await scoreToWav(score);

    assert.ok(wav instanceof Uint8Array);
    assert.ok(wav.length > 44, 'WAV file should be larger than 44 bytes');

    // Header checks
    const str = (start: number, len: number) => String.fromCharCode(...wav.slice(start, start + len));

    assert.strictEqual(str(0, 4), 'RIFF');
    assert.strictEqual(str(8, 4), 'WAVE');
    assert.strictEqual(str(12, 4), 'fmt ');
    assert.strictEqual(str(36, 4), 'data');

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const subchunk1Size = view.getUint32(16, true);
    assert.strictEqual(subchunk1Size, 16);

    const audioFormat = view.getUint16(20, true);
    assert.strictEqual(audioFormat, 1, '1 = PCM');

    const numChannels = view.getUint16(22, true);
    assert.strictEqual(numChannels, 2, 'Stereo');

    const sampleRate = view.getUint32(24, true);
    assert.strictEqual(sampleRate, 44100);

    const byteRate = view.getUint32(28, true);
    assert.strictEqual(byteRate, 44100 * 4);

    const blockAlign = view.getUint16(32, true);
    assert.strictEqual(blockAlign, 4);

    const bitsPerSample = view.getUint16(34, true);
    assert.strictEqual(bitsPerSample, 16);

    const dataSize = view.getUint32(40, true);
    assert.strictEqual(wav.length, 44 + dataSize);
    const context = TestOfflineContext.contexts.at(-1)!;
    assert.equal(context.sources.length, 4, 'uses shared sample BufferSources, not oscillators');
    assert.equal(context.sources[0].at, 0);
    assert.equal(context.sources[1].at, 0.5);
    assert.equal(context.sources[0].loop, false);
    let stereoFrames = 0;
    for (let offset = 44; offset < wav.length; offset += 4) {
      if (view.getInt16(offset, true) !== view.getInt16(offset + 2, true)) stereoFrames++;
    }
    assert.ok(stereoFrames > 100, 'test PCM left/right are preserved and interleaved independently');
  });

  test('handles muted parts properly in offline sample scheduling', async () => {
    const score = createMockScore();
    const wavAll = await scoreToWav(score);
    const wavMutedAll = await scoreToWav(score, { mutedParts: ['P1-staff1', 'P1-staff2'] });
    assert.ok(
      wavAll.subarray(44).some((byte) => byte !== 0),
      'test PCM bank produces nonzero output',
    );

    assert.ok(wavAll.length > 44);
    assert.ok(wavMutedAll.length > 44);

    // Muted all should be silence
    const view = new DataView(wavMutedAll.buffer, wavMutedAll.byteOffset, wavMutedAll.byteLength);
    let nonZero = 0;
    for (let i = 44; i < wavMutedAll.length; i += 2) {
      if (view.getInt16(i, true) !== 0) {
        nonZero++;
      }
    }
    assert.strictEqual(nonZero, 0, 'Fully muted score should result in silence');
  });

  test('rejects excessive durations before offline context allocation', async () => {
    const excessiveScore = createMockScore({
      tempo: 60,
      totalBeats: 3000, // 3000 beats at 60 bpm = 50 minutes > 20 minutes limit
      parts: [
        {
          id: 'P1',
          name: 'Long part',
          instrument: 0,
          notes: [{ id: 'n1', partId: 'P1', measure: 1, beat: 0, duration: 2500, midi: 60, velocity: 80 }],
        },
      ],
    });

    const before = TestOfflineContext.created;
    await assert.rejects(
      () => scoreToWav(excessiveScore),
      (err: Error) => {
        assert.ok(err.message.includes('exceeds the 20-minute limit'));
        assert.ok(err.message.includes('Shorten the score or export it in sections'));
        return true;
      },
    );
    assert.equal(TestOfflineContext.created, before);
  });

  test('256 MiB render-plus-PCM guard rejects before allocation', async () => {
    const before = TestOfflineContext.created;
    await assert.rejects(scoreToWav(createMockScore({ tempo: 60, totalBeats: 600, parts: [] })), /256 MiB/);
    assert.equal(TestOfflineContext.created, before);
  });

  test('missing decoder and failed rendering surface errors without silent substitution, retry can succeed', async () => {
    const old = globalThis.OfflineAudioContext;
    try {
      class MissingDecoder extends TestOfflineContext {
        constructor(channels: number, length: number, rate: number) {
          super(channels, length, rate);
          Object.defineProperty(this, 'decodeAudioData', { value: undefined });
        }
      }
      globalThis.OfflineAudioContext = MissingDecoder as unknown as typeof OfflineAudioContext;
      await assert.rejects(scoreToWav(createMockScore()), /lacks an audio decoder/);
      class FailedRenderer extends TestOfflineContext {
        async startRendering(): Promise<never> {
          throw new Error('test render failure');
        }
      }
      globalThis.OfflineAudioContext = FailedRenderer as unknown as typeof OfflineAudioContext;
      await assert.rejects(scoreToWav(createMockScore()), /Piano WAV rendering failed: test render failure/);
    } finally {
      globalThis.OfflineAudioContext = old;
    }
    assert.ok((await scoreToWav(createMockScore())).length > 44);
  });

  test('missing offline audio support rejects explicitly with no synth fallback', async () => {
    const old = globalThis.OfflineAudioContext;
    try {
      globalThis.OfflineAudioContext = undefined as unknown as typeof OfflineAudioContext;
      await assert.rejects(scoreToWav(createMockScore()), /Offline audio rendering is unavailable/);
    } finally {
      globalThis.OfflineAudioContext = old;
    }
  });
});

describe('MIDI channel allocation, overlapping voices, and percussion semantics', () => {
  function parseMidiTrackEvents(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 14;
    const tracks: { trackIndex: number; events: { tick: number; type: number; channel: number; data: number[] }[] }[] =
      [];
    const numTracks = view.getUint16(10);
    const variable = () => {
      let n = 0;
      let b: number;
      do {
        b = bytes[offset++];
        n = n * 128 + (b & 127);
      } while (b & 128);
      return n;
    };
    for (let track = 0; track < numTracks; track++) {
      const end = offset + 8 + view.getUint32(offset + 4);
      offset += 8;
      let tick = 0;
      const trackEvents: { tick: number; type: number; channel: number; data: number[] }[] = [];
      while (offset < end) {
        tick += variable();
        const status = bytes[offset++];
        if (status === 255) {
          offset++;
          const length = variable();
          offset += length;
        } else if ((status & 240) === 192) {
          trackEvents.push({ tick, type: 192, channel: status & 15, data: [bytes[offset++]] });
        } else {
          const type = status & 240;
          const channel = status & 15;
          const d1 = bytes[offset++];
          const d2 = bytes[offset++];
          trackEvents.push({ tick, type, channel, data: [d1, d2] });
        }
      }
      tracks.push({ trackIndex: track, events: trackEvents });
    }
    return tracks;
  }

  test('both voices export the part dynamics at their attack beats after a backup', async () => {
    const direction = (symbol: string) =>
      `<direction><direction-type><dynamics><${symbol}/></dynamics></direction-type></direction>`;
    const note = (step: string, voice: number) =>
      `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type></note>`;
    const score =
      await readScore(`<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
        ${direction('p')}${note('C', 1)}${direction('f')}${note('D', 1)}
        <backup><duration>2</duration></backup>${note('E', 2)}${note('F', 2)}
      </measure></part></score-partwise>`);
    const attacks = parseMidiTrackEvents(exportMidi(score))[1].events.filter((event) => event.type === 0x90);
    assert.deepEqual(
      attacks.map(({ tick, data }) => [tick, ...data]),
      [
        [0, 60, 48],
        [0, 64, 48],
        [480, 62, 92],
        [480, 65, 92],
      ],
    );
  });

  test('rejects score when melodic parts exceed 15 channels', () => {
    // 16 melodic parts alternating registered instruments ('piano-bright', 'guitar-acoustic')
    const registeredInstruments: InstrumentId[] = [
      'piano-bright',
      'guitar-acoustic',
      'bass-electric',
      'strings',
      'synth-pad',
    ];
    const parts = Array.from({ length: 16 }, (_, i) => ({
      id: `p${i}`,
      name: `Part ${i}`,
      instrument: 0,
      notes: [{ id: `n${i}`, partId: `p${i}`, measure: 1, beat: 0, duration: 1, midi: 60, velocity: 80 }],
    }));
    const score = createMockScore({ parts });
    const partInstruments: Record<string, InstrumentId> = {};
    for (let i = 0; i < 16; i++) {
      partInstruments[`p${i}`] = registeredInstruments[i % registeredInstruments.length];
    }
    assert.throws(() => exportMidi(score, { partInstruments }), /exceed the 15-channel limit/);
  });

  test('rejects score when 16 melodic parts share identical registered instrument without cross-part channel merge', () => {
    // 16 melodic parts all using default piano-bright
    const parts = Array.from({ length: 16 }, (_, i) => ({
      id: `p${i}`,
      name: `Part ${i}`,
      instrument: 0,
      notes: [{ id: `n${i}`, partId: `p${i}`, measure: 1, beat: 0, duration: 1, midi: 60, velocity: 80 }],
    }));
    const score = createMockScore({ parts });
    assert.throws(
      () => exportMidi(score, { partInstruments: Object.fromEntries(parts.map((p) => [p.id, 'piano-bright'])) }),
      /exceed the 15-channel limit/,
    );
  });

  test('muted parts keep their track but take no channels from a large ensemble solo', () => {
    const parts = Array.from({ length: 18 }, (_, i) => ({
      id: `p${i}`,
      name: `Part ${i}`,
      instrument: 0,
      notes: [{ id: `n${i}`, partId: `p${i}`, measure: 1, beat: 0, duration: 1, midi: 50 + i, velocity: 80 }],
    }));
    const tracks = parseMidiTrackEvents(
      exportMidi(createMockScore({ parts }), { mutedParts: parts.slice(0, -1).map((part) => part.id) }),
    );
    assert.equal(tracks.length, 19);
    assert.ok(tracks.slice(1, -1).every((track) => !track.events.length));
    assert.deepEqual(
      tracks
        .at(-1)
        ?.events.filter((event) => event.type === 0x90)
        .map((event) => event.data[0]),
      [67],
    );
  });

  test('allocates independent melodic channels when interleaved with drum parts without premature wrap', () => {
    // 15 melodic parts and 1 drum part (total 16 parts). Drum is placed at index 1.
    const registeredInstruments: InstrumentId[] = [
      'piano-bright',
      'guitar-acoustic',
      'bass-electric',
      'strings',
      'synth-pad',
    ];
    const parts = Array.from({ length: 16 }, (_, i) => {
      if (i === 1) {
        return {
          id: 'drum-part',
          name: 'Drums',
          instrument: 0,
          notes: [
            { id: 'dn', partId: 'drum-part', measure: 1, beat: 0, duration: 1, midi: 36, percussion: 36, velocity: 80 },
          ],
        };
      }
      return {
        id: `p${i}`,
        name: `Part ${i}`,
        instrument: 0,
        notes: [{ id: `n${i}`, partId: `p${i}`, measure: 1, beat: 0, duration: 1, midi: 60, velocity: 80 }],
      };
    });
    const score = createMockScore({ parts });
    const partInstruments: Record<string, InstrumentId> = { 'drum-part': 'drums' };
    for (let i = 0; i < 16; i++) {
      if (i !== 1) partInstruments[`p${i}`] = registeredInstruments[i % registeredInstruments.length];
    }

    const midi = exportMidi(score, { partInstruments });
    const tracks = parseMidiTrackEvents(midi);
    // Track 0 is conductor, tracks 1..16 are parts
    assert.equal(tracks.length, 17);

    // Drum track (track 2, index 1 in parts) must be on channel 9
    const drumTrack = tracks[2];
    const drumNote = drumTrack.events.find((e) => e.type === 144);
    assert.equal(drumNote?.channel, 9);

    // All 15 melodic tracks must have distinct channels from MELODIC_CHANNELS, no duplicates
    const melodicChannels: number[] = [];
    for (let i = 0; i < 16; i++) {
      if (i === 1) continue;
      const track = tracks[i + 1];
      const noteOn = track.events.find((e) => e.type === 144);
      assert.ok(noteOn, `part ${i} should have a Note On event`);
      assert.notEqual(noteOn.channel, 9, `melodic part ${i} must not use drum channel 9`);
      melodicChannels.push(noteOn.channel);
    }
    assert.equal(melodicChannels.length, 15);
    const uniqueChannels = new Set(melodicChannels);
    assert.equal(uniqueChannels.size, 15, 'all 15 melodic parts must receive distinct channels without conflict');
  });

  test('merges overlapping notes of same pitch so intermediate NoteOff does not truncate sustain, keeping off-before-on for abutting notes', () => {
    const score = createMockScore({
      parts: [
        {
          id: 'P1',
          name: 'Polyphonic Part',
          instrument: 0,
          notes: [
            // Voice 1: long note from beat 0 to beat 4 (ticks 0..1920)
            { id: 'v1', partId: 'P1', measure: 1, beat: 0, duration: 4, midi: 60, velocity: 80 },
            // Voice 2: overlapping note from beat 1 to beat 2 (ticks 480..960) on same pitch
            { id: 'v2', partId: 'P1', measure: 1, beat: 1, duration: 1, midi: 60, velocity: 80 },
            // Abutting note: immediately follows Voice 1 from beat 4 to beat 5 (ticks 1920..2400)
            { id: 'v3', partId: 'P1', measure: 1, beat: 4, duration: 1, midi: 60, velocity: 90 },
          ],
        },
      ],
    });

    const midi = exportMidi(score);
    const tracks = parseMidiTrackEvents(midi);
    const partTrack = tracks[1];
    const pitch60Events = partTrack.events.filter((e) => e.data[0] === 60 && (e.type === 144 || e.type === 128));

    // There should be NO NoteOff at tick 960 (which would prematurely kill Voice 1)
    const tick960Off = pitch60Events.find((e) => e.tick === 960 && e.type === 128);
    assert.equal(
      tick960Off,
      undefined,
      'intermediate NoteOff at tick 960 must not be emitted to avoid truncating long note',
    );

    // Voice 1 should sustain until tick 1920.
    // At tick 1920, NoteOff must precede NoteOn (off-before-on) to retrigger abutting Voice 3.
    const tick1920Events = pitch60Events.filter((e) => e.tick === 1920);
    assert.equal(tick1920Events.length, 2, 'tick 1920 should have both NoteOff and NoteOn');
    assert.equal(tick1920Events[0].type, 128, 'NoteOff must come before NoteOn at tick 1920 (off-before-on)');
    assert.equal(tick1920Events[1].type, 144, 'NoteOn must follow NoteOff at tick 1920');

    // Final NoteOff at tick 2400
    const finalOff = pitch60Events.find((e) => e.tick === 2400 && e.type === 128);
    assert.ok(finalOff, 'final NoteOff should occur at tick 2400');
  });

  test('treats percussion on non-drum instruments (piano-warm) as melodic pitch and respects transpose', () => {
    const score = createMockScore({
      parts: [
        {
          id: 'P1',
          name: 'Piano with percussion field',
          instrument: 0,
          notes: [{ id: 'n1', partId: 'P1', measure: 1, beat: 0, duration: 1, midi: 60, percussion: 36, velocity: 80 }],
        },
      ],
    });

    const midi = exportMidi(score, {
      transpose: 12,
      partInstruments: { P1: 'piano-warm' },
    });
    const tracks = parseMidiTrackEvents(midi);
    const partTrack = tracks[1];
    const noteOn = partTrack.events.find((e) => e.type === 144);
    assert.ok(noteOn);

    // Non-drums instrument must use melodic channel (not 9) and apply transpose (60 + 12 = 72)
    assert.notEqual(noteOn.channel, 9, 'piano-warm with percussion note must NOT use drum channel 9');
    assert.equal(noteOn.data[0], 72, 'piano-warm with percussion note must transpose midi (60 + 12 = 72)');
  });
});
