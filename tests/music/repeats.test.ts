import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { buildRepeatPlayback } from '../../src/music/repeats';
import type { ScoreMeasure } from '../../src/music/types';

const forward = '<barline location="left"><repeat direction="forward"/></barline>';
const backward = (times?: string, location = 'right') =>
  `<barline location="${location}"><repeat direction="backward"${times === undefined ? '' : ` times="${times}"`}/></barline>`;
const ending = (number: string, type: string, location = type === 'start' ? 'left' : 'right') =>
  `<barline location="${location}"><ending number="${number}" type="${type}"/></barline>`;
function run(contents: string[], otherParts: string[][] = []) {
  const part = (items: string[], index: number) =>
    `<part id="P${index}">${items.map((body, i) => `<measure number="${i + 1}">${body}</measure>`).join('')}</part>`;
  const root = new DOMParser().parseFromString(
    `<score-partwise>${[contents, ...otherParts].map(part).join('')}</score-partwise>`,
    'application/xml',
  ).documentElement;
  assert.ok(root);
  const measures: ScoreMeasure[] = contents.map((_, i) => ({ number: i + 1, startBeat: i * 4, duration: 4 }));
  return buildRepeatPlayback(root, measures, contents.length * 4);
}
const path = (result: ReturnType<typeof run>) => result.playback.segments.map((s) => s.sourceStart / 4 + 1);

test('implicit measure-one start and explicit adjacent ordinary repeats expand with exact times', () => {
  assert.deepEqual(path(run(['', backward()])), [1, 2, 1, 2]);
  assert.deepEqual(path(run([forward, backward('3'), forward, backward('2')])), [1, 2, 1, 2, 1, 2, 3, 4, 3, 4]);
  const eight = run([forward + backward('8')]);
  assert.equal(eight.playback.totalBeats, 32);
  assert.equal(eight.warnings.length, 0);
});

test('multiple parts must agree exactly about written repeat topology', () => {
  const agreed = run([forward, backward()], [[forward, backward()]]);
  assert.equal(agreed.playback.expanded, true);
  for (const other of [
    ['', ''],
    [forward, backward('3')],
  ]) {
    const conflict = run([forward, backward()], [other]);
    assert.equal(conflict.playback.expanded, false);
    assert.match(conflict.warnings[0], /parts/i);
  }
});

test('matching parts follow multi-measure endings, then resume ordinary repeats after the second ending', () => {
  const bars = [
    '',
    ending('1', 'start'),
    ending('1', 'discontinue') + backward(),
    ending('2', 'start'),
    ending('2', 'stop'),
    forward,
    backward('3'),
  ];
  const result = run(bars, [bars]);
  assert.deepEqual(path(result), [1, 2, 3, 1, 4, 5, 6, 7, 6, 7, 6, 7]);
  assert.equal(result.playback.totalBeats, 48);
  assert.deepEqual(result.warnings, []);

  const shifted = [...bars];
  shifted[1] = '';
  shifted[2] += ending('1', 'start');
  const mismatch = run(bars, [shifted]);
  assert.equal(mismatch.playback.expanded, false);
  assert.match(mismatch.warnings[0], /parts/);
});

test('one ambiguous ending leaves the entire score in written order, including earlier valid repeats', () => {
  const first = ending('1', 'start');
  const close = ending('1', 'stop');
  const second = ending('2', 'start') + ending('2', 'discontinue');
  for (const malformed of [
    [first + close + backward()], // missing second ending
    [first + backward(), second], // missing first closure
    [first + close, backward(), second], // backward not at the first ending's close
    [first + close + backward(), '', second], // gap before the second ending
    [first + close + backward(), ending('2', 'start')], // unclosed second ending
    [first + close + backward(), ending('2', 'start') + ending('1', 'stop')],
    [first + close + backward(), second + backward()], // another repeat in the second ending
    [first + close + backward(), ending('2', 'start'), forward, ending('2', 'stop'), backward()],
    [first + close + backward('3'), second],
    [ending('1,2', 'start') + close + backward(), second],
    [first + close + backward(), second, ending('3', 'start') + ending('3', 'stop')],
    [first + ending('1', 'stop', 'left') + backward(), second],
    [ending('1', 'start', 'middle') + close + backward(), second],
    ['<direction><ending type="start" number="1"/></direction>' + first + close + backward(), second],
    [first + first + close + backward(), second],
  ]) {
    const bars = [forward + backward(), forward, ...malformed];
    const result = run(bars);
    assert.deepEqual(
      result.playback,
      {
        expanded: false,
        totalBeats: bars.length * 4,
        segments: [{ sourceStart: 0, sourceEnd: bars.length * 4, playStart: 0 }],
      },
      bars.join(''),
    );
    assert.match(result.warnings[0], /written order without repeats/);
  }
});

test('nested, unmatched, ambiguous, unsupported location/times and advanced forms safely fall back', () => {
  const examples = [
    [forward, forward, backward(), backward()],
    [forward, ''],
    [backward(), backward()],
    ['<barline><repeat direction="forward"/></barline>', backward()],
    [backward(undefined, 'left')],
    [backward('0')],
    [backward('9')],
    [backward('2.5')],
    [backward('NaN')],
    ['<barline><repeat direction="sideways"/></barline>'],
    ['<repeat direction="backward"/>'],
    ['<barline><ending type="start" number="1"/></barline>'],
    ['<direction><direction-type><segno/></direction-type></direction>'],
    ['<direction><direction-type><coda/></direction-type></direction>'],
    ['<direction><direction-type><words>D.C. al Fine</words></direction-type></direction>'],
    ['<direction><sound dalsegno="segno"/></direction>'],
  ];
  for (const example of examples) {
    const result = run(example);
    assert.equal(result.playback.expanded, false, example.join(''));
    assert.equal(result.playback.totalBeats, example.length * 4);
    assert.ok(result.warnings.length > 0);
  }
});

test('segment count is bounded without truncated playback and straight scores stay compact', () => {
  const content = Array.from({ length: 1251 }, (_, i) => (i === 0 ? forward : i === 1250 ? backward('8') : ''));
  const result = run(content);
  assert.equal(result.playback.expanded, false);
  assert.match(result.warnings[0], /10000/);
  assert.equal(result.playback.totalBeats, 5004);
  const straight = run(Array(10001).fill(''));
  assert.equal(straight.playback.expanded, false);
  assert.equal(straight.playback.segments.length, 1);
  assert.equal(straight.warnings.length, 0);
});
