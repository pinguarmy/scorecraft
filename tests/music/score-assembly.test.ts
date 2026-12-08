import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { assembleRecognizedScore, openingMeter, readingQuality, splitPages } from '../../src/music/score-assembly';
import { readScore } from '../../src/music';

/** A measure as Audiveris writes it: drawn measures carry a width, filler rests do not. */
type Cell = { pitch?: string; clef?: 'G' | 'F'; drawn: boolean; divisions?: number; staves?: number };
type PartSpec = { name: string; cells: Cell[] };

function note(pitch: string, duration: number, staff = 1) {
  const [step, octave] = [pitch[0], pitch.slice(1)];
  return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>whole</type><staff>${staff}</staff></note>`;
}
function rest(duration: number) {
  return `<note><rest measure="yes"/><duration>${duration}</duration><voice>1</voice></note>`;
}

/** Systems of two measures each: a new system starts at measures 1, 3, 5... */
function score(parts: PartSpec[], firstNumber = 1): string {
  const list = parts
    .map(
      (part, index) =>
        `<score-part id="P${index + 1}"><part-name>${part.name}</part-name><score-instrument id="P${index + 1}-I1"><instrument-name>${part.name}</instrument-name></score-instrument></score-part>`,
    )
    .join('');
  const body = parts
    .map((part, index) => {
      let divisions = 1;
      const measures = part.cells
        .map((cell, m) => {
          const attributes: string[] = [];
          if (m === 0 || (cell.divisions && cell.divisions !== divisions)) {
            divisions = cell.divisions ?? divisions;
            attributes.push(`<divisions>${divisions}</divisions>`);
            if (m === 0)
              attributes.push('<key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>');
            if (cell.staves) attributes.push(`<staves>${cell.staves}</staves>`);
            attributes.push(`<clef><sign>${cell.clef ?? 'G'}</sign><line>${cell.clef === 'F' ? 4 : 2}</line></clef>`);
          }
          const print = m % 2 === 0 && m > 0 ? '<print new-system="yes"/>' : '';
          const content = cell.pitch ? note(cell.pitch, 4 * divisions) : rest(4 * divisions);
          const width = cell.drawn ? ' width="200"' : '';
          return `<measure number="${firstNumber + m}"${width}>${print}${attributes.length ? `<attributes>${attributes.join('')}</attributes>` : ''}${content}</measure>`;
        })
        .join('');
      return `<part id="P${index + 1}">${measures}</part>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Test</work-title></work><part-list>${list}</part-list>${body}</score-partwise>`;
}
const on = (pitch: string, clef: 'G' | 'F' = 'G'): Cell => ({ pitch, clef, drawn: true });
const off = (clef: 'G' | 'F' = 'G'): Cell => ({ clef, drawn: false });
const empty = (clef: 'G' | 'F' = 'G'): Cell => ({ clef, drawn: true });

function partNames(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.getElementsByTagName('part-name')).map((node) => node.textContent ?? '');
}
async function pitchesByPart(xml: string) {
  const parsed = await readScore(xml, 'assembled.musicxml');
  return parsed.parts.map((part) => part.notes.map((item) => `${item.beat}:${item.midi}`));
}

test('voices relabelled between systems become one part each, keeping every note in place', async () => {
  const xml = score([
    { name: 'SOPRANO', cells: [on('E5'), on('D5'), off(), off()] },
    { name: 'BASS', cells: [on('C3', 'F'), on('G2', 'F'), off('F'), off('F')] },
    { name: 'S.', cells: [off(), off(), on('C5'), on('B4')] },
    { name: 'B.', cells: [off('F'), off('F'), on('A2', 'F'), on('G2', 'F')] },
  ]);
  const result = assembleRecognizedScore([xml]);
  assert.equal(result.partsBefore, 4);
  assert.equal(result.partsAfter, 2);
  assert.deepEqual(partNames(result.xml), ['SOPRANO', 'BASS']);
  assert.deepEqual(await pitchesByPart(result.xml), [
    ['0:76', '4:74', '8:72', '12:71'],
    ['0:48', '4:43', '8:45', '12:43'],
  ]);
});

test('unnamed parts follow their position and OCR misreadings of pedal still match', async () => {
  const xml = score([
    { name: 'Voice', cells: [on('C5'), on('C5'), off(), off()] },
    { name: 'Ped.', cells: [on('C3', 'F'), on('C3', 'F'), off('F'), off('F')] },
    { name: 'Voice', cells: [off(), off(), on('D5'), on('D5')] },
    { name: 'Fed.', cells: [off('F'), off('F'), on('D3', 'F'), on('D3', 'F')] },
  ]);
  const result = assembleRecognizedScore([xml]);
  assert.equal(result.partsAfter, 2);
  assert.deepEqual(partNames(result.xml), ['Voice', 'Ped.']);
});

test('part names with one OCR letter wrong or cut short still match, but other names do not', () => {
  const misread = score([
    { name: 'PIANO', cells: [on('C5'), on('C5'), off(), off()] },
    { name: 'BASS', cells: [on('C3', 'F'), on('C3', 'F'), off('F'), off('F')] },
    { name: 'PIANQ', cells: [off(), off(), on('D5'), on('D5')] },
    { name: "BASSl-'S", cells: [off('F'), off('F'), on('D3', 'F'), on('D3', 'F')] },
  ]);
  const result = assembleRecognizedScore([misread]);
  assert.equal(result.partsAfter, 2);
  assert.deepEqual(partNames(result.xml), ['PIANO', 'BASS']);
  const cutShort = score([
    { name: 'Bass', cells: [on('C3', 'F'), on('C3', 'F'), off('F'), off('F')] },
    { name: 'BAS', cells: [off('F'), off('F'), on('D3', 'F'), on('D3', 'F')] },
  ]);
  assert.equal(assembleRecognizedScore([cutShort]).partsAfter, 1);
  const other = score([
    { name: 'Bass', cells: [on('C3', 'F'), on('C3', 'F'), off('F'), off('F')] },
    { name: 'Bar.', cells: [off('F'), off('F'), on('D3', 'F'), on('D3', 'F')] },
  ]);
  assert.equal(assembleRecognizedScore([other]).partsAfter, 2);
});

test('parts drawn in the same system, or with different names, never merge', () => {
  const sameSystem = score([
    { name: 'Voice', cells: [on('C5'), on('C5'), empty(), on('C5')] },
    { name: 'Voice', cells: [on('A4'), on('A4'), on('A4'), on('A4')] },
  ]);
  assert.equal(assembleRecognizedScore([sameSystem]).partsAfter, 2);
  const differentNames = score([
    { name: 'Flute', cells: [on('C5'), on('C5'), off(), off()] },
    { name: 'Oboe', cells: [off(), off(), on('D5'), on('D5')] },
  ]);
  assert.equal(assembleRecognizedScore([differentNames]).partsAfter, 2);
});

test('a later source with other divisions gets its own divisions so durations stay right', async () => {
  const xml = score([
    { name: 'Alto', cells: [on('A4'), on('A4'), off(), off()] },
    { name: 'A.', cells: [{ ...off(), divisions: 3 }, off(), on('B4'), on('C5')] },
  ]);
  const result = assembleRecognizedScore([xml]);
  assert.equal(result.partsAfter, 1);
  assert.deepEqual(await pitchesByPart(result.xml), [['0:69', '4:69', '8:71', '12:72']]);
});

test('page runs exported separately join in order with continuing measure numbers', async () => {
  const first = score([
    { name: 'Voice', cells: [on('C5'), on('D5')] },
    { name: 'Voice', cells: [on('C3', 'F'), on('D3', 'F')] },
  ]);
  const second = score([
    { name: 'Voice', cells: [on('E5'), on('F5')] },
    { name: 'Voice', cells: [on('E3', 'F'), on('F3', 'F')] },
  ]);
  const result = assembleRecognizedScore([first, second]);
  assert.equal(result.partsBefore, 4);
  assert.equal(result.partsAfter, 2);
  const parsed = await readScore(result.xml, 'assembled.musicxml');
  assert.equal(parsed.measures.length, 4);
  assert.deepEqual(await pitchesByPart(result.xml), [
    ['0:72', '4:74', '8:76', '12:77'],
    ['0:48', '4:50', '8:52', '12:53'],
  ]);
  assert.deepEqual(
    Array.from(new DOMParser().parseFromString(result.xml, 'application/xml').getElementsByTagName('measure'))
      .slice(0, 4)
      .map((measure) => measure.getAttribute('number')),
    ['1', '2', '3', '4'],
  );
});

test('scores without layout information keep their parts', () => {
  const xml = score([
    { name: 'Voice', cells: [{ pitch: 'C5', drawn: false }, { drawn: false }] },
    { name: 'Voice', cells: [{ drawn: false }, { pitch: 'D5', drawn: false }] },
  ]);
  const result = assembleRecognizedScore([xml]);
  assert.equal(result.partsAfter, 2);
});

test('a two-staff part never merges with a one-staff part', () => {
  const xml = score([
    { name: 'Organ', cells: [{ ...on('C4'), staves: 2 }, on('C4'), off(), off()] },
    { name: 'Organ', cells: [off(), off(), on('D4'), on('D4')] },
  ]);
  assert.equal(assembleRecognizedScore([xml]).partsAfter, 2);
});

/** One part of quarter notes: `lengths` gives the quarters in each measure. */
function meterScore(time: string | undefined, lengths: number[], implicitFirst = false): string {
  const measures = lengths
    .map((length, index) => {
      const attributes =
        index === 0
          ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key>${
              time
                ? `<time symbol="cut"><beats>${time.split('/')[0]}</beats><beat-type>${time.split('/')[1]}</beat-type></time>`
                : ''
            }<clef><sign>G</sign><line>2</line></clef></attributes>`
          : '';
      const notes = Array.from({ length }, () => note('C5', 1)).join('');
      const implicit = index === 0 && implicitFirst ? ' implicit="yes"' : '';
      return `<measure number="${index}"${implicit}>${attributes}${notes}</measure>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
}

test('a time signature the notes contradict is replaced, so measures keep their length', async () => {
  // A cut-time sign read as 6/4: every measure holds four quarters, and the first is marked a pickup.
  const assembled = assembleRecognizedScore([meterScore('6/4', [4, 4, 4, 4, 4, 3, 4, 4], true)]);
  assert.deepEqual(assembled.meter, { from: '6/4', to: '4/4', firstMeasure: 1, lastMeasure: 8 });
  assert.match(assembled.xml, /<time><beats>4<\/beats><beat-type>4<\/beat-type><\/time>/);
  assert.doesNotMatch(assembled.xml, /implicit|symbol="cut"/);
  const read = await readScore(assembled.xml);
  assert.deepEqual(
    read.measures.map((measure) => measure.duration),
    [4, 4, 4, 4, 4, 4, 4, 4],
  );
});

test('a score without a time signature gets the one its measures agree on', () => {
  const assembled = assembleRecognizedScore([meterScore(undefined, [1, 3, 3, 3, 3, 3, 3, 2])]);
  assert.deepEqual(assembled.meter, { to: '3/4', firstMeasure: 1, lastMeasure: 8 });
  assert.match(
    assembled.xml,
    /<key><fifths>0<\/fifths><\/key><time><beats>3<\/beats><beat-type>4<\/beat-type><\/time>/,
  );
});

test('a recognized time signature that some measures fit is kept', () => {
  // Missed notes leave most measures short, but a fair share still fits 4/4.
  const assembled = assembleRecognizedScore([meterScore('4/4', [4, 3, 3, 4, 3, 4, 3, 3, 4, 3, 4])]);
  assert.equal(assembled.meter, undefined);
  assert.match(assembled.xml, /<beats>4<\/beats>/);
});

test('reading quality counts the notes in measures that fill their time signature', () => {
  const xml = meterScore('4/4', [3, 4, 4, 3, 4, 2]);
  // The pickup and the last measure are not checked when the score holds the whole piece.
  assert.deepEqual(readingQuality(xml), { notes: 15, fittingNotes: 12 });
  // A later page starts with a full measure and stops before the end.
  assert.deepEqual(readingQuality(xml, { opening: false, closing: false }), { notes: 20, fittingNotes: 12 });
});

/**
 * Two parts; `breaks` are the measure indices where Audiveris starts a new page. With `bassOff`
 * the bass is left out of the systems after the first page, so only the soprano marks the breaks.
 */
function pagedScore(breaks: number[], count = 6, bassOff = false): string {
  const part = (id: string, pitch: string, clef: string) => {
    const measures = Array.from({ length: count }, (_, index) => {
      const print = breaks.includes(index) && !(bassOff && id === 'P2') ? '<print new-page="yes"/>' : '';
      const attributes =
        index === 0
          ? `<attributes><divisions>2</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time>${clef}</attributes>`
          : '';
      const notes = Array.from({ length: 3 }, () => note(pitch, 2)).join('');
      return `<measure number="${index + 1}" width="100">${print}${attributes}${notes}</measure>`;
    }).join('');
    return `<part id="${id}">${measures}</part>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Bass</part-name></score-part></part-list>${part('P1', 'C5', '<clef><sign>G</sign><line>2</line></clef>')}${part('P2', 'C3', '<clef><sign>F</sign><line>4</line></clef>')}</score-partwise>`;
}

test('a score splits at its page breaks, each page carrying the attributes in force', async () => {
  const xml = pagedScore([3]);
  const pages = splitPages(xml);
  assert.equal(pages.length, 2);
  const second = await readScore(pages[1]);
  assert.deepEqual(
    second.measures.map((measure) => measure.duration),
    [3, 3, 3],
  );
  assert.deepEqual(
    second.parts.map((part) => part.notes[0].midi),
    [72, 48],
  );
  assert.match(pages[1], /<divisions>2<\/divisions><key><fifths>-1<\/fifths><\/key><time>/);
  // Joined again, the pages give back the original score.
  const joined = await readScore(assembleRecognizedScore(pages).xml);
  const original = await readScore(xml);
  assert.deepEqual(
    joined.parts.map((part) => part.notes.map((item) => `${item.beat}:${item.midi}`)),
    original.parts.map((part) => part.notes.map((item) => `${item.beat}:${item.midi}`)),
  );
  // Joined as pages, they leave out what each page's opening restates.
  const asPages = assembleRecognizedScore(pages, { pages: true }).xml;
  for (const element of ['divisions', 'key', 'time', 'clef'])
    assert.equal(asPages.match(new RegExp(`<${element}[ >]`, 'g'))?.length, 2, element);
  assert.deepEqual(splitPages(pagedScore([])), [pagedScore([])]);
  assert.equal(splitPages(pagedScore([2, 4], 6, true)).length, 3);
});

test('an assembled score says where each movement starts, and splits there too', () => {
  const assembled = assembleRecognizedScore([pagedScore([]), pagedScore([2], 4)]);
  assert.deepEqual(assembled.starts, [0, 6]);
  assert.equal(splitPages(assembled.xml).length, 2);
  assert.equal(splitPages(assembled.xml, assembled.starts).length, 3);
});

test('pages joined from different readings keep what changes at the join', () => {
  const [first] = splitPages(pagedScore([3]));
  const second = splitPages(pagedScore([3]).replaceAll('<divisions>2</divisions>', '<divisions>4</divisions>'))[1]
    .replaceAll('<duration>2</duration>', '<duration>4</duration>')
    .replaceAll('<fifths>-1</fifths>', '<fifths>2</fifths>');
  const xml = assembleRecognizedScore([first, second], { pages: true }).xml;
  // Each part states its divisions and key again where the second reading starts, not its time or clef.
  assert.equal(xml.match(/<divisions>4<\/divisions>/g)?.length, 2);
  assert.equal(xml.match(/<fifths>2<\/fifths>/g)?.length, 2);
  assert.equal(xml.match(/<time[ >]/g)?.length, 2);
  assert.equal(xml.match(/<clef[ >]/g)?.length, 2);
});

test('a reading of later pages is measured by the time signature in force where it starts', () => {
  const later = splitPages(pagedScore([3]))[1].replace(/<time>.*?<\/time>/g, '');
  assert.deepEqual(readingQuality(later, { opening: false, closing: false }), { notes: 0, fittingNotes: 0 });
  assert.deepEqual(readingQuality(later, { opening: false, closing: false, meter: 3 }), {
    notes: 18,
    fittingNotes: 18,
  });
  assert.equal(openingMeter(pagedScore([])), 3);
  assert.equal(openingMeter(later), undefined);
});
