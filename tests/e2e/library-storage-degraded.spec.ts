import { test, expect } from './helpers/test';
import { readFile } from 'node:fs/promises';
import { readScore } from '../../src/music';
import {
  ensureExportDetails,
  ensureNoteCorrection,
  ensurePlaybackOptions,
  ensureReviewDetails,
} from './helpers/workspace';

const title = 'Saved correction with browser storage blocked';
const xml = `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;
const file = { name: `${title}.musicxml`, mimeType: 'application/xml', buffer: Buffer.from(xml) };

test('blocked browser draft storage allows previews without replacing saved scores or drafts', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles(file);
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
  await ensureReviewDetails(page);
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  await page.locator('#correct-pitch').selectOption('62');
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');

  const { documents } = await page.request.get('/api/library').then((response) => response.json());
  const { id } = documents.find((item: { title: string }) => item.title === title);
  const endpoint = `/api/library/${encodeURIComponent(id)}`;
  const saved = await page.request.get(endpoint).then((response) => response.json());
  expect(saved.xml).toContain('<step>D</step>');

  // Leave a newer E4 draft in this profile's real IndexedDB without changing the server.
  await page.route(`**${endpoint}`, async (route) => {
    await route.fulfill({ status: 503, json: { message: 'Test save outage' } });
  });
  await page.locator('#correct-pitch').selectOption('64');
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(page.locator('.library-save-status')).toContainText('Save failed');

  const blocked = await page.context().newPage();
  await blocked.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Test blocks access to IndexedDB', 'SecurityError');
    };
  });
  let writes = 0;
  let readUnavailable = true;
  let releaseList!: () => void;
  const listGate = new Promise<void>((resolve) => {
    releaseList = resolve;
  });
  await blocked.route('**/api/library', async (route) => {
    await listGate;
    await route.continue();
  });
  await blocked.route('**/api/library/**', async (route) => {
    if (['PUT', 'PATCH'].includes(route.request().method())) writes++;
    if (readUnavailable && route.request().method() === 'GET') {
      await route.fulfill({ status: 503, json: { message: 'Test remote read outage' } });
    } else {
      await route.continue();
    }
  });
  await blocked.goto('/');
  const score = blocked.getByRole('button', { name: `Open score: ${title}` });
  await expect(blocked.getByText('Browser drafts are unavailable.', { exact: false })).toBeVisible();
  // Wait for the server-backed identity; never let an early click mistake a cached row for it.
  try {
    await expect(score).not.toBeEnabled({ timeout: 1000 });
  } finally {
    releaseList();
  }
  await expect(score).toBeEnabled();
  await expect(blocked.getByText('The local library is unavailable.', { exact: false })).toHaveCount(0);
  const resume = blocked.locator('.resume-practice');
  await expect(resume.getByRole('button', { name: 'Resume practice', exact: true })).toBeEnabled();
  await expect(resume).not.toContainText('Saved practice');
  await blocked.getByRole('button', { name: 'Refresh my scores' }).click();
  await expect(blocked.getByText('Browser drafts are unavailable.', { exact: false })).toBeVisible();

  await score.click();
  await expect(blocked.getByRole('alert')).toHaveText('Test remote read outage');
  await expect(blocked.locator('.score-render-host')).toHaveCount(0);
  await expect(blocked.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await expect(blocked.getByRole('button', { name: 'Import score', exact: true })).toBeVisible();
  await expect(score).toBeVisible();
  readUnavailable = false;
  await score.click();
  await expect(blocked.locator('.score-heading h2')).toHaveText(title);
  const status = blocked.locator('.library-save-status');
  await expect(status).toContainText('Changes you make here will not be saved to the library.');
  await ensureReviewDetails(blocked);
  await ensureNoteCorrection(blocked);
  await blocked.locator('#note-select').selectOption({ index: 1 });
  await expect(blocked.locator('.note-original strong')).toHaveText('D4');
  await blocked.locator('#correct-pitch').selectOption('65');
  await blocked.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(blocked.getByText('Changed D4 to F4 in measure 1.', { exact: false })).toBeVisible();
  await ensurePlaybackOptions(blocked);
  await blocked.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await expect(blocked.locator('#transpose')).toContainText('+1');
  const pendingDownload = blocked.waitForEvent('download');
  await status.getByRole('button', { name: 'Download MusicXML backup' }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe(`${title}.musicxml`);
  const backup = await readScore(await readFile((await download.path())!));
  expect(backup.parts[0].notes[0].midi).toBe(65); // Keep the F4 edit without the +1 practice transposition.
  await ensureExportDetails(blocked);
  const nextDownload = blocked.waitForEvent('download');
  await blocked.getByRole('button', { name: /^MusicXML/ }).click();
  const shifted = await nextDownload;
  const shiftedScore = await readScore(await readFile((await shifted.path())!));
  expect(shiftedScore.parts[0].notes[0].midi).toBe(66);
  expect(shifted.suggestedFilename()).toBe(`${title} - +1 semitone.musicxml`);
  await expect(status).toContainText('This is a file copy; it does not change the library.');
  await expect(blocked.getByRole('button', { name: 'Retry save', exact: true })).toHaveCount(0);
  await expect(blocked.getByRole('button', { name: 'Overwrite saved copy', exact: true })).toHaveCount(0);
  await blocked.getByLabel('Import score file').setInputFiles(file);
  await expect(blocked.getByRole('alert')).toContainText('Could not check browser drafts.');
  await blocked.close();
  expect(writes).toBe(0);
  const unchanged = await page.request.get(endpoint).then((response) => response.json());
  expect(unchanged.xml).toBe(saved.xml);
  expect(unchanged.updatedAt).toBe(saved.updatedAt);

  const recovery = await page.context().newPage();
  await recovery.goto('/');
  const recovered = recovery.getByRole('button', { name: `Open score: ${title}` });
  await expect(recovered.locator('.unsaved-badge')).toHaveText('Unsaved');
  await recovered.click();
  await ensureReviewDetails(recovery);
  await ensureNoteCorrection(recovery);
  await recovery.locator('#note-select').selectOption({ index: 1 });
  await expect(recovery.locator('.note-original strong')).toHaveText('E4');
});
