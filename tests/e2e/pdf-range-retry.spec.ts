import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from './helpers/test';

test('a failed PDF offers its original and a range retry immediately and from the archive', async ({ page }) => {
  const scanId = randomUUID();
  const retryId = randomUUID();
  const pdf = await readFile('public/samples/first-light.pdf');
  const score = await readFile('public/samples/first-light.musicxml', 'utf8');
  const scan = {
    id: scanId,
    status: 'error',
    createdAt: '2026-01-01T12:00:00Z',
    originalName: 'Synthetic publication.pdf',
    originalUrl: `/api/jobs/${scanId}/original`,
    message: 'No staff lines on physical PDF page 1.',
  };
  const retry = {
    ...scan,
    id: retryId,
    status: 'done',
    originalUrl: `/api/jobs/${retryId}/original`,
    resultUrl: `/api/jobs/${retryId}/score`,
    pageRange: { start: 3, end: 4 },
    pageCount: 6,
    warnings: ['This scan used only pages 3–4 of the original PDF. The full PDF is still available.'],
  };
  const retries: unknown[] = [];
  let validRetry = false;
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        ok: true,
        engine: { available: true, name: 'Audiveris' },
        limits: { maxUploadBytes: 20_000_000 },
      },
    }),
  );
  await page.route('**/api/recognize', (route) => route.fulfill({ json: { id: scanId } }));
  await page.route('**/api/jobs', (route) =>
    route.fulfill({ json: { jobs: validRetry ? [retry, scan] : [scan], retentionDays: 7 } }),
  );
  await page.route(`**/api/jobs/${scanId}`, (route) => route.fulfill({ json: scan }));
  await page.route(`**/api/jobs/${scanId}/retry`, (route) => {
    const selection = route.request().postDataJSON();
    retries.push(selection);
    if (selection.pageRange.end > 6)
      return route.fulfill({
        status: 400,
        json: { message: 'This PDF has 6 pages. Choose a first and last page between 1 and 6.' },
      });
    validRetry = true;
    return route.fulfill({ status: 202, json: { id: retryId } });
  });
  await page.route(`**/api/jobs/${retryId}`, (route) => route.fulfill({ json: retry }));
  await page.route(`**/api/jobs/${retryId}/original`, (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdf }),
  );
  await page.route(`**/api/jobs/${retryId}/score`, (route) =>
    route.fulfill({ contentType: 'application/vnd.recordare.musicxml+xml', body: score }),
  );
  await page.goto('/');
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: scan.originalName, mimeType: 'application/pdf', buffer: pdf });
  const alert = page.getByRole('alert').filter({ hasText: scan.message });
  await expect(alert).toBeVisible();
  await alert.getByText('Choose PDF pages and retry').click();
  await expect(alert.getByRole('link', { name: 'Open full PDF ↗' })).toHaveAttribute('href', scan.originalUrl);
  await expect(alert.getByText('Count from the very first PDF page', { exact: false })).toBeVisible();
  await alert.getByLabel('First page').fill('3');
  await alert.getByLabel('Last page').fill('7');
  await alert.getByRole('button', { name: 'Retry selected pages' }).click();
  await expect(alert).toHaveCount(0);
  const rangeError = page.getByRole('alert').filter({ hasText: 'This PDF has 6 pages.' });
  await expect(rangeError).toBeVisible();
  await expect(rangeError.getByLabel('First page')).toHaveValue('3');
  await rangeError.getByLabel('Last page').fill('4');
  await rangeError.getByRole('button', { name: 'Retry selected pages' }).click();
  await expect(page.locator('.notice')).toContainText('Loaded the selected PDF pages. The full PDF is available');
  expect(retries).toEqual([{ pageRange: { start: 3, end: 7 } }, { pageRange: { start: 3, end: 4 } }]);
  await expect(page.locator(`a[href="${retry.originalUrl}"][target="_blank"]`)).toHaveCount(1);

  await page.locator('details.library-management > summary').click();
  await page.getByRole('button', { name: 'Scan archive', exact: true }).click();
  await expect(page.locator(`[data-job-id="${retryId}"]`)).toContainText('Original PDF pages 3–4');
  const failedRow = page.locator(`[data-job-id="${scanId}"]`);
  await expect(failedRow.getByRole('button', { name: 'Skip page 1 and retry' })).toBeVisible();
  await failedRow.getByText('Choose PDF pages and retry').click();
  await expect(failedRow.getByRole('link', { name: 'Open full PDF ↗' })).toHaveAttribute('href', scan.originalUrl);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
  await expect(page.locator(`[data-job-id="${retryId}"]`)).toContainText('原 PDF 第 3–4 页');
  await expect(failedRow.getByLabel('起始页')).toBeVisible();
});
