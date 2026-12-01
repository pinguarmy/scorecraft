import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect } from './helpers/test';
import type { Page } from './helpers/test';
import { ensureReviewDetails } from './helpers/workspace';

// The archive-deletion journey uses the PNG and needs its own genuine new job.
// Use the PDF here so content-based deduplication does not share that job.
const fixture = path.resolve('public/samples/first-light.pdf');
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** Four quarter notes C D E F in one 4/4 measure, under a title that is unique to this test. */
const scanXml = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>${title}</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
${['C', 'D', 'E', 'F']
  .map((s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice></note>`)
  .join('')}</measure></part></score-partwise>`;

/**
 * Stand-in for the local recognition service: deterministic scan result, an original image and a
 * job list. The corrected score still goes through the real local library.
 */
async function mockScan(page: Page, title: string) {
  const id = randomUUID();
  const state = { resultAvailable: true, scoreRequests: 0 };
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        ok: true,
        engine: { available: true, name: 'Audiveris', version: 'mocked' },
        limits: { maxUploadBytes: 20 * 1024 * 1024 },
      },
    }),
  );
  await page.route('**/api/recognize', (route) => route.fulfill({ json: { id, reused: false } }));
  await page.route(`**/api/jobs/${id}`, (route) =>
    route.fulfill({ json: { id, status: 'done', resultUrl: `/api/jobs/${id}/score`, warnings: [] } }),
  );
  await page.route(`**/api/jobs/${id}/score`, (route) => {
    state.scoreRequests++;
    return state.resultAvailable
      ? route.fulfill({ contentType: 'application/vnd.recordare.musicxml+xml', body: scanXml(title) })
      : route.fulfill({ status: 404, body: 'gone' });
  });
  await page.route(`**/api/jobs/${id}/original`, (route) => route.fulfill({ contentType: 'image/png', body: gif }));
  await page.route('**/api/jobs', (route) =>
    route.fulfill({
      json: {
        jobs: [{ id, status: 'done', originalName: 'sheet.png', createdAt: new Date().toISOString() }],
        retentionDays: 7,
      },
    }),
  );
  return { id, state };
}

async function importScan(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles(file);
  await expect(page.getByText(/Scan results are ready/).first()).toBeVisible({ timeout: 200_000 });
}

async function correctFirstNote(page: Page) {
  await ensureReviewDetails(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  const before = Number(await page.locator('#correct-pitch').inputValue());
  await page.locator('#correct-pitch').selectOption(String(before + 2));
  await page.getByRole('button', { name: 'Apply pitch correction' }).click();
  await expect(page.getByText(/^Changed .* in measure 1/)).toBeVisible();
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
}

/** Reload and reopen the saved score by its stable library ID, never by a title that may repeat. */
async function reopen(page: Page, jobId: string) {
  await page.reload();
  await page.locator(`li[data-document-id="job:${jobId}"] button.recent-item`).click();
  await expect(page.locator('.library-save-status')).toBeVisible();
  await ensureReviewDetails(page);
}

const png = { name: 'sheet.png', mimeType: 'image/png', buffer: gif };

test.describe('scan review journey', () => {
  test('a saved correction is compared with the scan result and can be restored after reopening', async ({ page }) => {
    const { id } = await mockScan(page, `Scan Review ${randomUUID()}`);
    await importScan(page, png);
    await page
      .getByRole('button', { name: /Compare with original/ })
      .first()
      .click();
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    await ensureReviewDetails(page);
    await expect(changes).toContainText('No pitch differences from the scan result (4 notes compared)');

    await correctFirstNote(page);
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    await expect(changes).toContainText('Scan C4 → current D4');

    await page.locator('details.export-settings > summary').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /MusicXML/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.musicxml$/);

    // After a reload the undo history is empty, yet the scan pitch can still be recovered.
    await reopen(page, id);
    await expect(page.locator('.undo-button')).toBeDisabled();
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    await page.locator('#note-select').selectOption({ index: 1 });
    await expect(page.locator('.note-original')).toContainText('Current pitch');
    await expect(page.locator('.note-original')).toContainText('D4');
    await expect(page.locator('.scan-diff-note')).toContainText('Scan result pitch: C4');

    await changes.getByRole('button', { name: 'Restore C4 in measure 1, beat 1' }).click();
    await expect(page.getByText(/^Restored the scan pitch C4 \(was D4\) in measure 1/)).toBeVisible();
    await expect(changes).toContainText('No pitch differences from the scan result (4 notes compared)');
    await page.locator('.undo-button').click();
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
  });

  test('the scan result is fetched once, and only when the review panel is open', async ({ page }) => {
    const { id, state } = await mockScan(page, `Scan Fetch ${randomUUID()}`);
    await importScan(page, png);
    await correctFirstNote(page);
    await page.reload();
    state.scoreRequests = 0;
    await page.locator(`li[data-document-id="job:${id}"] button.recent-item`).click();
    await expect(page.locator('.library-save-status')).toBeVisible();
    await expect(page.locator('details.review-settings')).not.toHaveAttribute('open', '');
    await page.waitForTimeout(500);
    expect(state.scoreRequests).toBe(0);

    await ensureReviewDetails(page);
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    expect(state.scoreRequests).toBe(1);
    await page.locator('details.review-settings > summary').click();
    await ensureReviewDetails(page);
    await expect(changes).toBeVisible();
    expect(state.scoreRequests).toBe(1);
  });

  test('an unavailable scan result is reported, never shown as no changes', async ({ page }) => {
    const { id, state } = await mockScan(page, `Scan Gone ${randomUUID()}`);
    await importScan(page, png);
    await correctFirstNote(page);
    state.resultAvailable = false;
    await reopen(page, id);
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    await expect(changes).toContainText('The scan result is no longer available');
    await expect(changes).not.toContainText('No pitch differences');
    // Practice and corrections keep working without the scan result.
    await page.locator('#note-select').selectOption({ index: 1 });
    await expect(page.getByRole('button', { name: 'Apply pitch correction' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Play/ }).first()).toBeEnabled();
  });

  test('a temporary service error lets the musician retry comparison without reopening the score', async ({ page }) => {
    const { id } = await mockScan(page, `Retry comparison ${randomUUID()}`);
    await importScan(page, png);
    await correctFirstNote(page);
    await page.route(`**/api/jobs/${id}/score`, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await reopen(page, id);
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    await changes.getByRole('button', { name: 'Retry comparison' }).click({ timeout: 3000 });
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    await expect(changes).toContainText('Scan C4 → current D4');
  });

  test('the comparison is available in Chinese', async ({ page }) => {
    await mockScan(page, `Scan Chinese ${randomUUID()}`);
    await importScan(page, png);
    await correctFirstNote(page);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    const changes = page.getByRole('region', { name: '与扫描结果的差异' });
    await expect(changes).toContainText('音高与识别结果不同：1 处');
    await expect(changes).toContainText('识别 C4 → 当前 D4');
    await expect(changes.getByRole('button', { name: '把第 1 小节第 1 拍恢复为 C4' })).toBeVisible();
  });

  test('real recognition of First Light: correct, reopen and restore the scanned pitch', async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto('/');
    const health = await page.request.get('/api/health').then((r) => r.json());
    test.skip(!health.engine?.available, 'Audiveris is not available on this machine.');
    const recognized = page.waitForResponse((r) => r.url().endsWith('/api/recognize'));
    await page.getByLabel('Import score file').setInputFiles(fixture);
    const { id } = await (await recognized).json();
    await expect(page.getByText(/Scan results are ready/).first()).toBeVisible({ timeout: 200_000 });

    await correctFirstNote(page);
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    await reopen(page, id);
    await expect(changes).toContainText('Pitch differences from the scan result: 1');
    await changes.getByRole('button', { name: /^Restore .* in measure 1, beat 1/ }).click();
    await expect(changes).toContainText('No pitch differences from the scan result');
  });
});
