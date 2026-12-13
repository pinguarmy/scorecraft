import test from 'node:test';
import assert from 'node:assert/strict';
import { readScore } from '../../src/music/index';
import { excerptScore } from '../../src/music/excerpt';
import { getPlaybackScore } from '../../src/music/playback';
import { createTempoClock } from '../../src/music/tempo';
import { setLocale } from '../../src/i18n/runtime';

const note = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>';
const attributes = '<attributes><divisions>4</divisions></attributes>';
const sound = (bpm: number) => `<direction><sound tempo="${bpm}"/></direction>`;
const metro = (unit: string, perMinute: number, dots = '') =>
  `<direction><direction-type><metronome><beat-unit>${unit}</beat-unit>${dots}<per-minute>${perMinute}</per-minute></metronome></direction-type></direction>`;
const source = (...parts: string[][]) =>
  `<score-partwise version="4.0"><part-list>${parts.map((_, i) => `<score-part id="P${i}"><part-name>Voice ${i}</part-name></score-part>`).join('')}</part-list>${parts
    .map(
      (measures, p) =>
        `<part id="P${p}">${measures.map((content, i) => `<measure number="${i + 1}">${i ? '' : attributes}${content}</measure>`).join('')}</part>`,
    )
    .join('')}</score-partwise>`;

test('measure-start tempi follow score time, merge part duplicates and persist through unmarked measures', async () => {
  const score = await readScore(
    source([note, sound(60) + note, note], [sound(120) + note, metro('half', 30) + note, note]),
  );
  assert.equal(score.tempo, 120);
  assert.deepEqual(
    score.measures.map(({ tempo }) => tempo),
    [120, 60, 60],
  );
  assert.deepEqual(score.warnings, []);
});

test('duplicate tempo marks keep the same constant score shape', async () => {
  const score = await readScore(source([sound(120) + note, metro('quarter', 80, '<beat-unit-dot/>') + note]));
  assert.equal(score.tempo, 120);
  assert.ok(score.measures.every((measure) => !Object.hasOwn(measure, 'tempo')));
  assert.deepEqual(score.warnings, []);
});

test('ambiguous explicit changes keep the old single tempo and warn', async () => {
  const cases = [
    source([sound(120) + note, note], [sound(90) + note, sound(60) + note]),
    source([sound(120) + note, note + sound(60)]),
    source([sound(120) + note, '<direction><offset>4</offset><sound tempo="60"/></direction>' + note]),
    source([sound(120) + note, '<sound tempo="60"><offset>-4</offset></sound>' + note]),
    source([sound(120) + note, '<sound tempo="60" time-only="2"/>' + note]),
    source([sound(120) + note, sound(60) + note], [note]),
  ];
  for (const xml of cases) {
    const score = await readScore(xml);
    assert.equal(score.tempo, 120);
    assert.ok(score.measures.every((measure) => measure.tempo === undefined));
    assert.ok(score.warnings.some((warning) => warning.includes('whole score uses the first tempo marking')));
    try {
      setLocale('zh-CN');
      assert.ok(score.warnings.some((warning) => warning.includes('全曲采用第一个速度标记')));
    } finally {
      setLocale('en');
    }
  }
});

test('playback sound overrides the visible mark and words do not generate tempo changes', async () => {
  const direction =
    '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>95</per-minute></metronome><words>rit.</words></direction-type><offset>0</offset><sound tempo="90"/></direction>';
  const score = await readScore(
    source([
      sound(120) + note,
      direction + note,
      '<direction><direction-type><words>accel.</words></direction-type></direction>' + note,
    ]),
  );
  assert.deepEqual(
    score.measures.map(({ tempo }) => tempo),
    [120, 90, 90],
  );
  assert.deepEqual(score.warnings, []);
});

test('playback copies restore tempo at a repeat and carry it into an excerpt', async () => {
  const left = '<barline location="left"><repeat direction="forward"/></barline>';
  const right = '<barline location="right"><repeat direction="backward"/></barline>';
  const score = await readScore(source([left + sound(120) + note, sound(60) + note + right, note]));
  const played = getPlaybackScore(score);
  assert.deepEqual(
    played.measures.map(({ startBeat, tempo }) => [startBeat, tempo]),
    [
      [0, 120],
      [4, 60],
      [8, 120],
      [12, 60],
      [16, 60],
    ],
  );
  const excerpt = excerptScore(score, { start: 3, end: 3 });
  assert.equal(excerpt.measures[0].tempo, 60);
  assert.equal(excerpt.tempo, 120);
  assert.deepEqual(createTempoClock(excerpt, 90).changes, [{ beat: 0, bpm: 45 }]);
});

test('clock converts across tempo boundaries and extrapolates using opening and final speeds', async () => {
  const score = await readScore(source([sound(120) + note, sound(60) + note, note, sound(240) + note]));
  const clock = createTempoClock(score, 90);
  assert.deepEqual(clock.changes, [
    { beat: 0, bpm: 90 },
    { beat: 4, bpm: 45 },
    { beat: 12, bpm: 180 },
  ]);
  assert.equal(clock.bpmAt(3.999), 90);
  assert.equal(clock.bpmAt(4), 45);
  assert.equal(clock.bpmAt(12), 180);
  assert.equal(clock.beatToSeconds(-3), -2);
  assert.equal(clock.beatToSeconds(4), 8 / 3);
  assert.ok(Math.abs(clock.beatToSeconds(18) - 46 / 3) < 1e-12);
  assert.equal(clock.secondsToBeat(8 / 3), 4);
  for (const beat of [-3, 0, 2.5, 4, 5, 12, 17.25]) {
    assert.ok(Math.abs(clock.secondsToBeat(clock.beatToSeconds(beat)) - beat) < 1e-12);
  }
});

test('out-of-range written tempi are normalized before scaling and final BPMs stay within bounds', async () => {
  const score = await readScore(source([sound(500) + note, sound(250) + note, sound(5) + note]));
  assert.equal(score.tempo, 400);
  assert.deepEqual(
    score.measures.map(({ tempo }) => tempo),
    [500, 250, 5],
  );
  assert.deepEqual(createTempoClock(score, 200).changes, [
    { beat: 0, bpm: 200 },
    { beat: 4, bpm: 125 },
    { beat: 8, bpm: 20 },
  ]);
  assert.deepEqual(createTempoClock(score, 20).changes, [{ beat: 0, bpm: 20 }]);
  assert.ok(score.warnings.some((warning) => warning.includes('first tempo marking is outside')));
  assert.ok(score.warnings.some((warning) => warning.includes('later tempo markings are outside')));
});

test('constant clock keeps one event and tolerates invalid legacy export tempos', () => {
  const score = { tempo: 120, measures: [] };
  assert.deepEqual(createTempoClock(score).changes, [{ beat: 0, bpm: 120 }]);
  assert.equal(createTempoClock(score, 450).bpmAt(0), 400);
  assert.equal(createTempoClock(score, 10).bpmAt(0), 20);
  assert.equal(createTempoClock({ ...score, tempo: NaN }, 90).bpmAt(0), 90);
  assert.equal(createTempoClock({ ...score, tempo: 0 }).bpmAt(0), 120);
});
