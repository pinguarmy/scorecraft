import { randomUUID } from 'node:crypto';
import { test, expect } from './helpers/test';
import type { Page } from './helpers/test';
import { ensureReviewDetails } from './helpers/workspace';

// 24 quarter notes in 6 measures of 4/4. The scan result has C4 everywhere; the corrected copy
// has D4 for the first 22 notes. That is 22 differences: one page of 20 plus a second page of 2.
const NOTES = 24;
const CHANGED = 22;

const xml = (title: string, pitch: (index: number) => string) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>${title}</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">${Array.from({ length: NOTES / 4 }, (_, m) => {
  const attributes =
    m === 0
      ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
      : '';
  const notes = [0, 1, 2, 3]
    .map(
      (n) =>
        `<note><pitch><step>${pitch(m * 4 + n)}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice></note>`,
    )
    .join('');
  return `<measure number="${m + 1}">${attributes}${notes}</measure>`;
}).join('')}</part></score-partwise>`;

/** A saved, corrected scan is seeded straight into the isolated library; the scan result is stubbed. */
async function seed(page: Page) {
  const jobId = randomUUID();
  const title = `Scan Paging ${jobId}`;
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        ok: true,
        engine: { available: true, name: 'Audiveris', version: 'mocked' },
        limits: { maxUploadBytes: 1e7 },
      },
    }),
  );
  await page.route(`**/api/jobs/${jobId}`, (route) =>
    route.fulfill({ json: { id: jobId, status: 'done', resultUrl: `/api/jobs/${jobId}/score`, warnings: [] } }),
  );
  await page.route(`**/api/jobs/${jobId}/score`, (route) =>
    route.fulfill({ contentType: 'application/vnd.recordare.musicxml+xml', body: xml(title, () => 'C') }),
  );
  const saved = await page.request.put(`/api/library/${encodeURIComponent(`job:${jobId}`)}`, {
    data: {
      id: `job:${jobId}`,
      title,
      composer: '',
      source: 'scan.pdf',
      jobId,
      opened: Date.now(),
      xml: xml(title, (i) => (i < CHANGED ? 'D' : 'C')),
      session: {},
    },
  });
  expect(saved.ok()).toBe(true);
  return jobId;
}

async function open(page: Page, jobId: string) {
  await page.goto('/');
  await page.locator(`li[data-document-id="job:${jobId}"] button.recent-item`).click();
  await expect(page.locator('.library-save-status')).toBeVisible();
  await ensureReviewDetails(page);
}

test.describe('scan review paging', () => {
  test('differences beyond the first 20 can be reached, restored and paged back', async ({ page }) => {
    const jobId = await seed(page);
    await open(page, jobId);
    const changes = page.getByRole('region', { name: 'Changes from the scan result' });
    const items = changes.locator('.scan-changes-list li');
    const pager = changes.getByRole('group', { name: 'Pages of differences' });
    const previous = pager.getByRole('button', { name: 'Previous differences' });
    const next = pager.getByRole('button', { name: 'Next differences' });

    await expect(changes).toContainText('Pitch differences from the scan result: 22');
    await expect(items).toHaveCount(20);
    await expect(pager).toContainText('Showing differences 1–20 of 22');
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await expect(changes).not.toContainText('not listed here');
    const firstPage = await items.allInnerTexts();

    // The 21st and 22nd differences are measure 6, beats 1 and 2.
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(pager).toContainText('Showing differences 21–22 of 22');
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next).toBeFocused();
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Measure 6 · beat 1 · Piano');
    await expect(items.nth(1)).toContainText('Measure 6 · beat 2 · Piano');

    // Restore the 21st: the total drops to 21, and page 1 is untouched.
    await changes.getByRole('button', { name: 'Restore C4 in measure 6, beat 1' }).click();
    await expect(page.getByText(/^Restored the scan pitch C4 \(was D4\) in measure 6/)).toBeVisible();
    await expect(changes).toContainText('Pitch differences from the scan result: 21');
    await expect(pager).toContainText('Showing differences 21–21 of 21');
    await expect(items).toHaveCount(1);
    await previous.click();
    await expect(pager).toContainText('Showing differences 1–20 of 21');
    expect(await items.allInnerTexts()).toEqual(firstPage);

    // Restoring the last one leaves 20 differences on one page: the pager goes, the page does not stay at 2.
    await next.click();
    await changes.getByRole('button', { name: 'Restore C4 in measure 6, beat 2' }).click();
    await expect(changes).toContainText('Pitch differences from the scan result: 20');
    await expect(pager).toHaveCount(0);
    await expect(items).toHaveCount(20);
    expect(await items.allInnerTexts()).toEqual(firstPage);

    // Undo brings the 21st back and the pager returns on page 1.
    await page.locator('.undo-button').click();
    await expect(changes).toContainText('Pitch differences from the scan result: 21');
    await expect(pager).toContainText('Showing differences 1–20 of 21');
  });

  test('the pager is announced and labelled in Chinese', async ({ page }) => {
    const jobId = await seed(page);
    await open(page, jobId);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    const changes = page.getByRole('region', { name: '与扫描结果的差异' });
    const pager = changes.getByRole('group', { name: '差异分页' });
    await expect(pager).toContainText('显示第 1–20 处差异，共 22 处');
    await pager.getByRole('button', { name: '下一组差异' }).click();
    await expect(pager).toContainText('显示第 21–22 处差异，共 22 处');
    await expect(pager.getByRole('button', { name: '上一组差异' })).toHaveAttribute('aria-disabled', 'false');
    await expect(changes.getByRole('button', { name: '把第 6 小节第 2 拍恢复为 C4' })).toBeVisible();
  });
});
