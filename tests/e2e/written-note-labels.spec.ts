import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { ensureExportDetails, ensureNoteCorrection } from './helpers/workspace';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Written pitches</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1">
  <attributes><divisions>1</divisions><key><fifths>-3</fifths><mode>major</mode></key>
  <time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
  <note><pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
  <note><pitch><step>D</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental>sharp</accidental></note>
  <note><pitch><step>C</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental>flat</accidental></note>
  <note><pitch><step>B</step><alter>0</alter><octave>3</octave></pitch><duration>1</duration><type>quarter</type><accidental cautionary="yes">natural</accidental></note>
</measure></part></score-partwise>`;

async function openScore(page: Page) {
  await page.goto('/');
  await page
    .getByLabel(/Import score file|导入/)
    .first()
    .setInputFiles({
      name: 'written-pitches.musicxml',
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    });
  await expect(page.locator('.score-source')).toHaveText('written-pitches.musicxml');
  await ensureNoteCorrection(page);
}

async function download(page: Page) {
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^MusicXML/ }).click();
  return readFile((await (await pending).path())!, 'utf8');
}

test('review shows each note as spelled in the MusicXML before correction, after correction and after undo', async ({
  page,
}) => {
  await openScore(page);
  const selector = page.locator('#note-select');
  const current = page.locator('.note-original strong');
  const choices = page.locator('#correct-pitch');
  const before = await download(page);
  expect(before.match(/<pitch>.*?<\/pitch>/g)).toEqual([
    '<pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch>',
    '<pitch><step>D</step><alter>1</alter><octave>4</octave></pitch>',
    '<pitch><step>C</step><alter>-1</alter><octave>4</octave></pitch>',
    '<pitch><step>B</step><alter>0</alter><octave>3</octave></pitch>',
  ]);
  expect(before).toContain('<accidental cautionary="yes">natural</accidental>');
  for (const [index, name, midi] of [
    [1, 'E♭4', '63'],
    [2, 'D♯4', '63'],
    [3, 'C♭4', '59'],
    [4, 'B♮3', '59'],
  ] as const) {
    await selector.selectOption({ index });
    await expect(current).toHaveText(name);
    await expect(selector.locator('option:checked')).toHaveText(`${name} · Piano · beat ${index}`);
    await expect(choices).toHaveValue(midi);
  }

  await selector.selectOption({ index: 3 });
  await expect(choices.locator('option[value="63"]')).toHaveText('E♭4 · MIDI 63');
  await choices.selectOption('63');
  await page.getByRole('button', { name: 'Apply pitch correction' }).click();
  await expect(page.getByText('Changed C♭4 to E♭4 in measure 1.')).toBeVisible();
  await expect(current).toHaveText('E♭4');
  await expect(selector.locator('option:checked')).toHaveText('E♭4 · Piano · beat 3');
  expect(await download(page)).toBe(
    before.replace(
      '<pitch><step>C</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type><accidental>flat</accidental>',
      '<pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch><duration>1</duration><type>quarter</type>',
    ),
  );

  await page.getByRole('button', { name: /Undo correction/ }).click();
  await expect(selector).toHaveValue('');
  await selector.selectOption({ index: 3 });
  await expect(current).toHaveText('C♭4');
  await expect(selector.locator('option:checked')).toHaveText('C♭4 · Piano · beat 3');
  expect(await download(page)).toBe(before);
});

test.describe('Simplified Chinese', () => {
  test.use({ locale: 'zh-CN' });

  test('localizes review text without changing the written note name or octave', async ({ page }) => {
    await openScore(page);
    const selector = page.locator('#note-select');
    await selector.selectOption({ index: 3 });
    await expect(selector.locator('option:checked')).toHaveText('C♭4 · Piano · 第 3 拍');
    await expect(page.locator('.note-original span')).toHaveText('当前音高');
    await expect(page.locator('.note-original strong')).toHaveText('C♭4');
  });
});
