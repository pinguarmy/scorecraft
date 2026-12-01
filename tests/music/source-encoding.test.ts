import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'fflate';
import { readScore } from '../../src/music';

const title = "Étude d'été";
const composer = 'Anaïs Noël';
const lyric = 'Déjà';
const scoreXml = (encoding?: string) =>
  `<?xml version='1.0'${encoding === undefined ? '' : ` encoding = '${encoding}'`}?>
<score-partwise version="4.0">
  <work><work-title>${title}</work-title></work>
  <identification><creator type="composer">${composer}</creator></identification>
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><lyric><text>${lyric}</text></lyric></note>
  </measure></part>
</score-partwise>`;

const expectAccents = async (input: Parameters<typeof readScore>[0]) => {
  const score = await readScore(input);
  assert.equal(score.title, title);
  assert.equal(score.composer, composer);
  assert.ok(score.xml.includes(`<lyric><text>${lyric}</text></lyric>`));
  assert.equal(score.parts[0].notes[0].midi, 60);
};

test('declared ISO-8859-1 preserves accented MusicXML in a file and an MXL rootfile', async () => {
  const bytes = Buffer.from(scoreXml('ISO-8859-1'), 'latin1');
  const path = 'scores/Étude.musicxml';
  const archive = zipSync({
    'META-INF/container.xml': Buffer.from(
      `<?xml version="1.0" encoding="ISO-8859-1"?><container><rootfiles><rootfile full-path="${path}"/></rootfiles></container>`,
      'latin1',
    ),
    [path]: bytes,
  });
  await expectAccents(bytes);
  await expectAccents(archive);
});

test('a BOM takes precedence over the declaration; Unicode strings need no byte decoder', async () => {
  const xml = scoreXml('unsupported-example');
  await expectAccents(xml);
  await expectAccents(Buffer.from(`\uFEFF${xml}`, 'utf8'));
  await expectAccents(Buffer.from(`\uFEFF${xml}`, 'utf16le'));
  await expectAccents(Buffer.from(`\uFEFF${xml}`, 'utf16le').swap16());
  await expectAccents(Buffer.from(scoreXml(), 'utf8'));
});

test('unsupported encoding labels and invalid byte sequences fail instead of replacing text', async () => {
  await assert.rejects(readScore(Buffer.from(scoreXml('unsupported-example'), 'utf8')), /re-export.*UTF-8/i);
  await assert.rejects(readScore(Buffer.from(scoreXml('UTF-8'), 'latin1')), /re-export.*UTF-8/i);
  await assert.rejects(readScore(Buffer.from(scoreXml(), 'latin1')), /re-export.*UTF-8/i);
  const truncatedUtf16 = Buffer.from(`\uFEFF${scoreXml('UTF-16')}`, 'utf16le').subarray(0, -1);
  await assert.rejects(readScore(truncatedUtf16), /re-export.*UTF-8/i);
  await assert.rejects(readScore(Uint8Array.of(0xff, 0xfe, 0, 0, 0x3c, 0, 0, 0)), /re-export.*UTF-8/i);
});

test('MXL still rejects an archive above the total expanded size limit', async () => {
  const archive = zipSync({
    'main.musicxml': Buffer.from(scoreXml('ISO-8859-1'), 'latin1'),
    'filler.dat': new Uint8Array(20 * 1024 * 1024),
  });
  await assert.rejects(readScore(archive), /uncompressed MXL exceeds the 20 MB limit/i);
});
