import { readFile } from 'node:fs/promises';
import { expect, test } from './helpers/test';
import { ensureExportDetails, ensureNoteCorrection } from './helpers/workspace';

// Public synthetic score. The pitched guitar C2/D2 share MIDI numbers 36/38 with the mapped
// kick and snare (midi-unpitched 37/39), so the list shows both kinds with the same numbers.
const xml = `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Mixed kit review</work-title></work><part-list><score-part id="G"><part-name>Guitar</part-name></score-part><score-part id="D"><part-name>Drums</part-name><midi-instrument id="D-K"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument><midi-instrument id="D-S"><midi-channel>10</midi-channel><midi-unpitched>39</midi-unpitched></midi-instrument></score-part></part-list><part id="G"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type></note><note><pitch><step>D</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type></note><note><rest/><duration>2</duration><type>half</type></note></measure></part><part id="D"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes><note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><instrument id="D-K"/><type>quarter</type></note><note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><instrument id="D-S"/><type>quarter</type></note><note><rest/><duration>2</duration><type>half</type></note></measure></part></score-partwise>`;

async function exportedXml(page: import('@playwright/test').Page) {
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^MusicXML/ }).click();
  return (await readFile((await (await pending).path())!)).toString('utf8');
}

test('a mapped kick or snare is read-only with its MIDI key, while pitched C and D in the same piece stay editable', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'mixed-kit.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText('Mixed kit review');
  await ensureNoteCorrection(page);
  const list = page.locator('#note-select');
  await expect(list.locator('option')).toHaveText([
    'Select a note',
    'C2 · Guitar · beat 1',
    'D2 · Guitar · beat 2',
    'Percussion key 36 · Drums · beat 1',
    'Percussion key 38 · Drums · beat 2',
  ]);
  const before = await exportedXml(page);
  const undo = page.getByRole('button', { name: /Undo correction/ });

  // Mapped percussion: identified by key, no pitch editor, nothing to apply, nothing written.
  await list.selectOption({ label: 'Percussion key 36 · Drums · beat 1' });
  const info = page.getByTestId('percussion-note-info');
  await expect(info).toContainText('no pitch to correct');
  await expect(info).toContainText('MIDI percussion key 36');
  await expect(info).toContainText('does not remap drums');
  await expect(page.locator('.note-original strong')).toHaveText('Percussion key 36');
  await expect(page.locator('#correct-pitch')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Apply pitch correction' })).toHaveCount(0);
  await expect(page.locator('.note-editor')).not.toContainText(/C2|D2/);
  await expect(undo).toBeDisabled();
  expect(await exportedXml(page)).toBe(before);

  // The pitched C2 beside it (same MIDI number) still edits normally.
  await list.selectOption({ label: 'C2 · Guitar · beat 1' });
  await expect(page.getByTestId('percussion-note-info')).toHaveCount(0);
  await page.locator('#correct-pitch').selectOption('40');
  await page.getByRole('button', { name: 'Apply pitch correction' }).click();
  await expect(page.getByText('Changed C2 to E2 in measure 1.')).toBeVisible();
  await expect(list.locator('option')).toHaveText([
    'Select a note',
    'E2 · Guitar · beat 1',
    'D2 · Guitar · beat 2',
    'Percussion key 36 · Drums · beat 1',
    'Percussion key 38 · Drums · beat 2',
  ]);
  const after = await exportedXml(page);
  expect(after).not.toBe(before);
  expect(after.match(/<unpitched>/g)).toHaveLength(2);
  expect(after).toContain('<midi-unpitched>37</midi-unpitched>');
  expect(after).toContain('<midi-unpitched>39</midi-unpitched>');
  await undo.click();
  expect(await exportedXml(page)).toBe(before);
});

test.describe('Simplified Chinese', () => {
  test.use({ locale: 'zh-CN' });

  test('the percussion note explains itself in Chinese and offers no pitch edit', async ({ page }) => {
    await page.goto('/');
    await page
      .getByLabel(/导入|Import/)
      .first()
      .setInputFiles({
        name: 'mixed-kit.musicxml',
        mimeType: 'application/xml',
        buffer: Buffer.from(xml),
      });
    await expect(page.locator('.score-heading h2')).toHaveText('Mixed kit review');
    await ensureNoteCorrection(page);
    const list = page.locator('#note-select');
    await expect(list.locator('option')).toHaveText([
      '选择一个音符',
      'C2 · Guitar · 第 1 拍',
      'D2 · Guitar · 第 2 拍',
      '打击乐 MIDI 键 36 · Drums · 第 1 拍',
      '打击乐 MIDI 键 38 · Drums · 第 2 拍',
    ]);
    await list.selectOption({ label: '打击乐 MIDI 键 38 · Drums · 第 2 拍' });
    const info = page.getByTestId('percussion-note-info');
    await expect(info).toContainText('没有音高可校正');
    await expect(info).toContainText('MIDI 打击乐键 38');
    await expect(info).toContainText('不会重新映射鼓件');
    await expect(page.locator('#correct-pitch')).toHaveCount(0);
    await list.selectOption({ label: 'D2 · Guitar · 第 2 拍' });
    await expect(page.locator('#correct-pitch')).toBeVisible();
  });
});
