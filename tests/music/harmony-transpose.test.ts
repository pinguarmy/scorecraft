import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { readScore, transposeXml } from '../../src/music/index';

const slashChord = `<harmony placement="above"><root><root-step>D</root-step></root>
  <kind text="m">minor</kind><bass><bass-step>F</bass-step></bass></harmony>`;
const melody = '<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>';
const scoreXml = (measures: string) => `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Lead</part-name></score-part></part-list>
  <part id="P1">${measures}</part></score-partwise>`;
const leadSheet = scoreXml(`<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key>
  </attributes>${slashChord}${melody}</measure>`);
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

function chordPitches(xml: string) {
  return Array.from(parse(xml).getElementsByTagName('harmony'), (harmony) =>
    ['root', 'bass'].map((name) => {
      const step = harmony.getElementsByTagName(`${name}-step`)[0]?.textContent;
      const alter = Number(harmony.getElementsByTagName(`${name}-alter`)[0]?.textContent ?? 0);
      return step ? [step, alter] : null;
    }),
  );
}

test('transposes Dm/F with the written melody in both directions', async () => {
  const source = await readScore(leadSheet);
  assert.equal(source.parts[0].notes[0].midi, 62);
  assert.deepEqual(chordPitches(source.xml), [
    [
      ['D', 0],
      ['F', 0],
    ],
  ]);
  for (const { shift, fifths, chord } of [
    {
      shift: 1,
      fifths: -5,
      chord: [
        ['E', -1],
        ['G', -1],
      ],
    },
    {
      shift: -1,
      fifths: 5,
      chord: [
        ['C', 1],
        ['E', 0],
      ],
    },
    {
      shift: 2,
      fifths: 2,
      chord: [
        ['E', 0],
        ['G', 0],
      ],
    },
  ]) {
    const output = transposeXml(source.xml, shift);
    const shifted = await readScore(output);
    assert.equal(shifted.parts[0].notes[0].midi, 62 + shift);
    assert.equal(shifted.parts[0].notes.length, 1);
    assert.equal(parse(output).getElementsByTagName('fifths')[0].textContent, String(fifths));
    assert.deepEqual(chordPitches(output), [chord]);
    assert.equal(parse(output).getElementsByTagName('kind')[0].getAttribute('text'), 'm');
  }
});

test('uses the active key for the harmony staff and preserves chord markup', () => {
  const source = scoreXml(`<measure number="1"><attributes>
    <key><fifths>0</fifths></key><key number="2"><fifths>5</fifths></key><staves>2</staves>
    </attributes><harmony id="on-staff-two"><root><root-step color="#123456">G</root-step>
    <root-alter location="left">1</root-alter></root><kind text="7">dominant</kind>
    <bass arrangement="diagonal"><bass-separator text="/"/><bass-step>B</bass-step>
    <bass-alter>-1</bass-alter></bass><degree><degree-value>9</degree-value><degree-alter>-1</degree-alter>
    <degree-type>add</degree-type></degree><offset>1</offset><staff>2</staff></harmony>${melody}</measure>
    <measure number="2">${slashChord}${melody}</measure>`);
  const output = transposeXml(source, 2);
  const harmony = parse(output).getElementsByTagName('harmony')[0];
  // Staff 2 moves to D-flat major, so the root is spelled B-flat, not A-sharp.
  assert.deepEqual(chordPitches(output), [
    [
      ['B', -1],
      ['C', 0],
    ],
    [
      ['E', 0],
      ['G', 0],
    ],
  ]);
  assert.equal(harmony.getAttribute('id'), 'on-staff-two');
  assert.equal(harmony.getElementsByTagName('root-step')[0].getAttribute('color'), '#123456');
  assert.equal(harmony.getElementsByTagName('root-alter')[0].getAttribute('location'), 'left');
  assert.equal(harmony.getElementsByTagName('bass')[0].getAttribute('arrangement'), 'diagonal');
  assert.equal(harmony.getElementsByTagName('bass-separator')[0].getAttribute('text'), '/');
  assert.equal(harmony.getElementsByTagName('bass-alter').length, 0);
  assert.equal(harmony.getElementsByTagName('degree-alter')[0].textContent, '-1');
  assert.equal(harmony.getElementsByTagName('offset')[0].textContent, '1');
});

test('leaves functional groups, no-chord symbols and free text unchanged', () => {
  const relative =
    '<numeral><numeral-root>2</numeral-root><numeral-alter>-1</numeral-alter></numeral>' +
    '<kind>minor</kind><bass><bass-step>F</bass-step></bass>';
  const legacy = '<harmony><function>V/V</function><kind>dominant</kind></harmony>';
  const noChord = '<harmony><root><root-step text="">C</root-step></root><kind text="N.C.">none</kind></harmony>';
  const direction = '<direction><direction-type><words>Dm/F</words></direction-type></direction>';
  const stacked =
    '<harmony arrangement="vertical">' +
    relative +
    '<root><root-step>D</root-step></root><kind>minor</kind><bass><bass-step>F</bass-step></bass></harmony>';
  const source = scoreXml(`<measure number="1">${direction}${legacy}${noChord}${stacked}${melody}</measure>`);
  const output = transposeXml(source, -1);
  for (const unchanged of [direction, legacy, noChord, relative]) assert.ok(output.includes(unchanged));
  assert.match(output, /<root-step>C<\/root-step><root-alter>1<\/root-alter>/);
  assert.match(output, /<bass-step>E<\/bass-step>/);
  for (const shift of [0, 12, -12]) assert.ok(transposeXml(source, shift).includes(stacked));
});
