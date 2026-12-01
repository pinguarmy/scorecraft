import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWithOsmd } from './harness';

// Newly authored CC0 structural fixture. No private score pitches, text or measures.
const fixture = (closed: boolean) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Open line study</work-title></work><part-list><score-part id="P1"><part-name>Test piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction><direction-type><octave-shift type="up" size="15" number="1"/></direction-type></direction><note id="test-n0"><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure><measure number="2"><note id="test-n1"><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>${closed ? '<direction><direction-type><octave-shift type="stop" size="15" number="1"/></direction-type></direction>' : ''}</measure></part></score-partwise>`;

for (const closed of [false, true]) {
  test(`${closed ? 'closed' : 'open'} ottava renders through the last measure without changing musical data`, async () => {
    const { result } = await renderWithOsmd(fixture(closed));
    if (!result.ok) assert.fail(result.stack);
    assert.equal(result.measures, 2);
    assert.equal(result.parts, 1);
    assert.equal(result.inputNotes, 2);
    assert.equal(result.unchanged, true);
    assert.equal(result.svgs, 1);
    assert.equal(result.octaveDrawn, true);
    assert.deepEqual(result.octaveEndMeasures, [2]);
    assert.deepEqual(result.cursor, { sourceBeat: 4, measure: 2 });
    if (closed) assert.deepEqual(result.warnings, []);
    else {
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /八度移位线缺少结束标记/);
    }
  });
}
