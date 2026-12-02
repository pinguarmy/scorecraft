import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { readScore } from '../../src/music';
import { expect, test } from './helpers/test';
import { createAuthoredScoreXml, ensureExportDetails, ensurePlaybackOptions } from './helpers/workspace';

for (const outcome of ['download', 'failure'] as const) {
  test(`a pending WAV ${outcome} names its score without replacing a newer import error`, async ({ page }) => {
    // Hold only the render completion; use the browser's actual offline synthesizer.
    await page.addInitScript((outcome) => {
      const render = OfflineAudioContext.prototype.startRendering;
      OfflineAudioContext.prototype.startRendering = async function () {
        const audio = await render.call(this);
        document.documentElement.dataset.wavReady = 'true';
        await new Promise<void>((resolve) => window.addEventListener('release-wav', () => resolve(), { once: true }));
        if (outcome === 'failure') throw new Error('Offline rendering interrupted');
        return audio;
      };
    }, outcome);
    await page.goto('/');
    const input = page.getByLabel('Import score file');
    const open = async (title: string) => {
      await input.setInputFiles({
        name: `${title}.musicxml`,
        mimeType: 'application/xml',
        buffer: Buffer.from(createAuthoredScoreXml(title, { measures: 1 })),
      });
      await expect(page.locator('.score-heading h2')).toHaveText(title);
    };
    await open('Morning rehearsal');
    await ensureExportDetails(page);
    await page.getByRole('button', { name: /^WAV/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-wav-ready', 'true');
    await open('Evening rehearsal');
    await ensureExportDetails(page);
    const panel = page.locator('#export-settings');
    await expect(panel.getByRole('status')).toContainText('Preparing Morning rehearsal');
    await input.setInputFiles({
      name: 'incomplete.musicxml',
      mimeType: 'application/xml',
      buffer: Buffer.from('<score-partwise><part>'),
    });
    const alert = page.locator('.notice[role="alert"]');
    await expect(alert).toBeVisible();
    const reason = await alert.textContent();
    const download = outcome === 'download' ? page.waitForEvent('download') : null;
    await page.evaluate(() => window.dispatchEvent(new Event('release-wav')));
    if (download) {
      const wav = await download;
      expect(wav.suggestedFilename()).toContain('Morning rehearsal');
      const bytes = await readFile((await wav.path())!);
      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
      await expect(panel.getByRole('status')).toHaveText(`Download started: ${wav.suggestedFilename()}`);
    } else {
      await expect(panel.getByRole('alert')).toContainText('Could not export Morning rehearsal');
      await expect(panel.getByRole('alert')).toContainText('Offline rendering interrupted');
    }
    await expect(panel.getByRole('button', { name: /^WAV/ })).toBeEnabled();
    await expect(page.locator('.score-heading h2')).toHaveText('Evening rehearsal');
    await expect(alert).toHaveText(reason!);
  });
}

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
