import { readFile } from 'node:fs/promises';
import { readScore } from '../../src/music';
import { expect, test } from './helpers/test';
import { createAuthoredScoreXml, ensureExportDetails } from './helpers/workspace';

test('a transposed UTF-16 score downloads as UTF-8 XML that other readers can open', async ({ page }) => {
  const title = '练习曲 · Étude';
  const xml = createAuthoredScoreXml(title).replace('encoding="UTF-8"', 'encoding="UTF-16"');
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'study.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(`\uFEFF${xml}`, 'utf16le'),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^MusicXML/ }).click();
  const bytes = await readFile((await (await pending).path())!);
  const exported = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  expect(exported).toMatch(/^<\?xml[^?]*encoding="UTF-8"/i);
  expect(exported).toContain(title);
  expect((await readScore(bytes)).parts[0].notes[0].midi).toBe(61);
});
