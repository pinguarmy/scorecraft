import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { readScore } from '../../src/music';
import { expect, test } from './helpers/test';
import { createAuthoredScoreXml, ensureExportDetails, ensurePlaybackOptions } from './helpers/workspace';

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
  await ensurePlaybackOptions(page);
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

for (const extension of ['musicxml', 'mxl']) {
  test(`a declared ISO-8859-1 ${extension} keeps its accents in the library and UTF-8 download`, async ({ page }) => {
    const title = `Étude d'été (${extension})`;
    const composer = 'Anaïs Noël';
    const lyric = 'Déjà';
    const xml = createAuthoredScoreXml(title, { composer, measures: 1 })
      .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
      .replace('</note>', `<lyric><text>${lyric}</text></lyric></note>`);
    const encoded = Buffer.from(xml, 'latin1');
    const buffer =
      extension === 'mxl'
        ? Buffer.from(
            zipSync({
              'META-INF/container.xml': strToU8(
                '<?xml version="1.0"?><container><rootfiles><rootfile full-path="scores/study.musicxml"/></rootfiles></container>',
              ),
              'scores/study.musicxml': encoded,
            }),
          )
        : encoded;

    await page.goto('/');
    await page.getByLabel('Import score file').setInputFiles({
      name: `study.${extension}`,
      mimeType: extension === 'mxl' ? 'application/vnd.recordare.musicxml' : 'application/xml',
      buffer,
    });
    await expect(page.locator('.score-heading h2')).toHaveText(title);
    await expect(page.locator('.score-paper svg').first()).toBeVisible();
    await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
    const library = await (await page.request.get('/api/library')).json();
    const item = library.documents.find((doc: { title: string }) => doc.title === title);
    const saved = await (await page.request.get(`/api/library/${item.id}`)).json();
    expect(saved.composer).toBe(composer);
    expect(saved.xml).toContain(`<lyric><text>${lyric}</text></lyric>`);

    await ensureExportDetails(page);
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: /^MusicXML/ }).click();
    const bytes = await readFile((await (await pending).path())!);
    const exported = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    expect(exported).toMatch(/^<\?xml[^?]*encoding="UTF-8"/);
    expect(exported).toContain(title);
    expect(exported).toContain(composer);
    expect(exported).toContain(`<lyric><text>${lyric}</text></lyric>`);
    expect((await readScore(bytes)).title).toBe(title);
  });
}

test('an invalid MusicXML byte stream offers a UTF-8 recovery step and is not saved', async ({ page }) => {
  await page.goto('/');
  const before = await (await page.request.get('/api/library')).json();
  const xml = createAuthoredScoreXml('Étude invalid bytes');
  const file = {
    name: 'invalid.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml, 'latin1'), // The file declares UTF-8 but contains Latin-1 bytes.
  };
  const notice = page.locator('.notice[role="alert"]');
  await page.getByLabel('Import score file').setInputFiles(file);
  await expect(notice).toContainText('Re-export the score as UTF-8 MusicXML');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
  await page.getByLabel('导入乐谱文件').setInputFiles(file);
  await expect(notice).toContainText('请重新导出为 UTF-8 MusicXML');
  expect(await (await page.request.get('/api/library')).json()).toEqual(before);
});
