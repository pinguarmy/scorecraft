import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readScore } from '../../src/music';
import { expect, test } from './helpers/test';
import type { Page } from './helpers/test';
import { ensureNoteCorrection, ensurePlaybackOptions, ensureReviewDetails } from './helpers/workspace';

const LIMIT = 8 * 1024 * 1024;
// Each CJK character is 3 UTF-8 bytes. The padding counts toward the library's byte limit,
// not its character count: 3.0M characters is 9.0 MB, 2.6M characters is 7.8 MB.
const scoreXml = (title: string, cjkPadding: number) =>
  `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>${title}</work-title></work><!--${'谱'.repeat(cjkPadding)}--><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;

async function importXml(page: Page, title: string, xml: string) {
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: `${title}.musicxml`, mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
}
function watchWrites(page: Page) {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (['PUT', 'PATCH'].includes(request.method()) && request.url().includes('/api/library/')) {
      writes.push(request.method());
    }
  });
  return writes;
}
const libraryTitles = (page: Page) =>
  page.request.get('/api/library').then(async (r) => (await r.json()).documents.map((d: { title: string }) => d.title));

test('a score over 8 MiB of UTF-8 is practice-only: no doomed request, no retry, and the backup is the real corrected, untransposed file', async ({
  page,
}) => {
  const title = `Over limit ${Date.now()}`;
  const xml = scoreXml(title, 3_000_000);
  expect(xml.length).toBeLessThan(LIMIT); // fewer than 8M characters...
  expect(Buffer.byteLength(xml)).toBeGreaterThan(LIMIT); // ...but more than 8 MiB of bytes
  await page.goto('/');
  const writes = watchWrites(page);
  await importXml(page, title, xml);

  const status = page.locator('.library-save-status');
  await expect(status).toHaveClass(/too-large/);
  await expect(status).toContainText('Practice only. Not saved to your library.');
  await expect(status).toContainText('8.59 MiB');
  await expect(status).toContainText('up to 8 MiB');
  await expect(status).not.toContainText('Saved to local library');
  await expect(status.getByRole('button', { name: 'Retry save' })).toHaveCount(0);
  await expect(status.getByRole('button', { name: 'Overwrite saved copy' })).toHaveCount(0);
  await expect(page.locator('.unsaved-badge').first()).toBeVisible();
  expect(writes).toEqual([]);
  expect(await libraryTitles(page)).not.toContain(title);

  // Correct C4 to D4 in the browser. The corrected XML is what must survive, still without any request.
  await ensureReviewDetails(page);
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  await page.locator('#correct-pitch').selectOption('62');
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(status).toHaveClass(/too-large/);

  // Practice settings and transposition keep working, and still send nothing.
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await expect(page.locator('#transpose')).toContainText('+1');
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('70');
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);

  const pending = page.waitForEvent('download');
  await status.getByRole('button', { name: 'Download MusicXML backup' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(`${title}.musicxml`);
  const bytes = await readFile((await download.path())!);
  expect(bytes.length).toBeGreaterThan(LIMIT);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  expect(text).toMatch(/^<\?xml[^?]*encoding="UTF-8"/i);
  expect(text).toContain(title);
  expect(text).toContain('谱'.repeat(1000));
  // The corrected D4, exactly as held in memory, although practice is transposed +1 (which would be D♯4).
  const reread = await readScore(bytes);
  expect(reread.title).toBe(title);
  expect(reread.parts[0].notes[0].midi).toBe(62);
  expect(text).toMatch(/<step>D<\/step>\s*<octave>4<\/octave>/);
  expect(text).not.toContain('<step>C</step>');
  expect(text).not.toContain('<alter>');
  await mkdir('evidence/library-size', { recursive: true });
  await writeFile(
    'evidence/library-size/over-limit-summary.json',
    JSON.stringify(
      { sourceChars: xml.length, sourceUtf8Bytes: Buffer.byteLength(xml), downloadBytes: bytes.length, writes: 0 },
      null,
      2,
    ),
  );

  // The download is a file copy. It never claims or causes a library save.
  await expect(status).toContainText('does not change the library');
  await expect(status).toContainText('Practice only');
  await expect(status).not.toContainText('Saved to local library');
  await expect(page.locator('.notice')).not.toContainText(/saved|exported/i);
  expect(writes).toEqual([]);
  expect(await libraryTitles(page)).not.toContain(title);
  await page.screenshot({
    path: 'evidence/library-size/over-limit.png',
    clip: { x: 0, y: 0, width: 1280, height: 560 },
  });
});

test('a large score below the byte limit still saves to the library', async ({ page }) => {
  const title = `Under limit ${Date.now()}`;
  const xml = scoreXml(title, 2_600_000); // 7.8 MB, 2.6M characters
  expect(Buffer.byteLength(xml)).toBeLessThanOrEqual(LIMIT);
  expect(Buffer.byteLength(xml)).toBeGreaterThan(7 * 1024 * 1024);
  await page.goto('/');
  await importXml(page, title, xml);
  const status = page.locator('.library-save-status');
  await expect(status).toContainText('Saved to local library');
  await expect(status).not.toHaveClass(/too-large/);
  await expect(status.getByRole('button', { name: 'Download MusicXML backup' })).toHaveCount(0);
  const list = await page.request.get('/api/library').then((r) => r.json());
  const saved = list.documents.find((d: { title: string }) => d.title === title);
  expect(saved.xmlBytes).toBeGreaterThan(7 * 1024 * 1024);
  expect(saved.xmlBytes).toBeLessThanOrEqual(LIMIT);
});

test('a save conflict offers the exact-file backup before the overwrite', async ({ page }) => {
  const title = `Conflict backup ${Date.now()}`;
  await page.goto('/');
  await importXml(page, title, scoreXml(title, 10));
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
  await page.route('**/api/library/**', async (route) => {
    if (['PUT', 'PATCH'].includes(route.request().method())) {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: '{"message":"Another window updated it."}',
      });
    } else await route.continue();
  });
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('71');
  const status = page.locator('.library-save-status');
  await expect(status).toContainText('Save conflict');
  const labels = await status.getByRole('button').allInnerTexts();
  expect(labels).toEqual(['Download MusicXML backup', 'Overwrite saved copy']);
  const pending = page.waitForEvent('download');
  await status.getByRole('button', { name: 'Download MusicXML backup' }).click();
  const bytes = await readFile((await (await pending).path())!);
  expect((await readScore(bytes)).title).toBe(title);
  await expect(status).toContainText('Save conflict');
  await expect(status).not.toContainText('Saved to local library');
});
