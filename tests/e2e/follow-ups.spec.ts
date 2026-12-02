import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './helpers/test';
import { createAuthoredScoreXml, ensureMeasureControls } from './helpers/workspace';

async function openDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
}

test('tempo and loop fields keep what is typed and settle it on Enter or leaving the field', async ({ page }) => {
  await openDemo(page);
  const tempo = page.getByRole('spinbutton', { name: 'Tempo', exact: true });
  const paperMeta = page.locator('.paper-meta');
  await expect(tempo).toHaveValue('88');

  // Clearing the field and typing 1, 2, 0 must not snap to 20 on the way to 120.
  await tempo.click();
  await tempo.press('ControlOrMeta+a');
  await tempo.press('Backspace');
  await expect(tempo).toHaveValue('');
  await tempo.pressSequentially('1');
  await expect(tempo).toHaveValue('1');
  await expect(paperMeta).toContainText('88 BPM');
  await tempo.pressSequentially('20');
  await expect(tempo).toHaveValue('120');
  // A complete, valid value takes effect while typing (existing specs rely on fill() alone).
  await expect(paperMeta).toContainText('120 BPM');
  await tempo.press('Enter');
  await expect(tempo).toHaveValue('120');
  await expect(page.locator('#tempo-error')).toHaveCount(0);

  // Out of range: kept while typing, clamped with a hint on Enter.
  await tempo.fill('450');
  await expect(tempo).toHaveValue('450');
  await expect(paperMeta).toContainText('120 BPM');
  await tempo.press('Enter');
  await expect(tempo).toHaveValue('400');
  await expect(paperMeta).toContainText('400 BPM');
  await expect(page.getByRole('alert').filter({ hasText: 'Changed to 400.' })).toBeVisible();
  await expect(tempo).toHaveAttribute('aria-invalid', 'true');

  // Cleared and left: the current value comes back.
  await tempo.fill('');
  await tempo.blur();
  await expect(tempo).toHaveValue('400');
  await expect(page.getByRole('alert').filter({ hasText: 'Restored to 400.' })).toBeVisible();

  // Loop end below the start stays as typed until settled; it is not rewritten mid-typing.
  await ensureMeasureControls(page);
  const start = page.getByRole('spinbutton', { name: 'Loop start measure' });
  const end = page.getByRole('spinbutton', { name: 'Loop end measure' });
  await start.fill('5');
  await expect(end).toHaveValue('5');
  await end.click();
  await end.press('ControlOrMeta+a');
  await end.pressSequentially('1');
  await expect(end).toHaveValue('1');
  await end.press('Enter');
  await expect(end).toHaveValue('5');
  await expect(page.locator('#loop-range-error')).toHaveText(
    'End measure: Enter a whole number from 5 to 8. Changed to 5.',
  );
  await end.press('ControlOrMeta+a');
  await end.pressSequentially('7');
  await expect(end).toHaveValue('7');
  await expect(page.locator('#loop-range-error')).toHaveCount(0);
  await page.getByRole('button', { name: 'Loop these measures', exact: true }).click();
  await expect(page.locator('.practice-state')).toContainText('Loop measures 5 to 7');
});

test('scan retention text follows the period the server reports', async ({ page }) => {
  await page.route('**/api/jobs', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ jobs: [], retentionDays: 3 }),
    }),
  );
  await page.goto('/');
  await page.locator('.library-management > summary').click();
  await expect(page.locator('.library-management > p.micro-copy')).toContainText(
    'The scan archive keeps originals for 3 days.',
  );
  await page.locator('.about-panel > summary').click();
  await expect(page.locator('.about-panel')).toContainText('The archive keeps original images and PDFs for 3 days.');
  await expect(page.locator('.library')).not.toContainText('7 days');

  const title = `Retention Large ${randomUUID()}`;
  await page.getByLabel('Import score file').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(createAuthoredScoreXml(title, { largePadding: true })),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(page.locator('.library-save-status small')).toContainText(
    'The scan archive keeps originals for 3 days.',
  );
});

test('a score reopened unchanged from the library does not claim to be saving', async ({ page }) => {
  await openDemo(page);
  const status = page.locator('.library-save-status > span');
  await expect(status).toHaveText('Saved to local library');
  const id = await page.locator('.saved-document-list li:has(.recent-item.active)').getAttribute('data-document-id');
  expect(id).toBeTruthy();

  // Fresh page: no save state for this document yet. While the document is read from the
  // library, hold the browser outbox (IndexedDB) so the saver cannot report back.
  await page.reload();
  const documentPath = `/api/library/${encodeURIComponent(id!)}`;
  await page.route(
    (url) => url.pathname === documentPath,
    async (route) => {
      if (route.request().method() === 'GET') {
        await page.evaluate(
          () =>
            new Promise<void>((resolve, reject) => {
              const request = indexedDB.open('scorecraft-library-outbox', 1);
              request.onupgradeneeded = () => request.result.createObjectStore('pending-documents', { keyPath: 'id' });
              request.onerror = () => reject(request.error);
              request.onsuccess = () => {
                const store = request.result
                  .transaction('pending-documents', 'readonly')
                  .objectStore('pending-documents');
                const w = window as unknown as { releaseOutbox?: boolean };
                const spin = () => {
                  if (!w.releaseOutbox) store.count().onsuccess = spin;
                };
                spin();
                resolve();
              };
            }),
        );
      }
      await route.continue();
    },
  );
  await page.locator(`li[data-document-id="${id}"] button`).click();
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  await page.waitForTimeout(500);
  await expect(status).not.toHaveText('Saving…');
  await expect(status).toHaveText('Matches the local library copy');
  await page.evaluate(() => {
    (window as unknown as { releaseOutbox?: boolean }).releaseOutbox = true;
  });
  await expect(status).toHaveText('Saved to local library');
});

test('recognition that finishes after the window narrows opens the phone tools sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const jobId = randomUUID();
  const title = `Narrowed During Recognition ${Date.now()}`;
  let finished = false;
  await page.route('**/api/health', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        engine: { available: true, name: 'Audiveris', version: 'mocked' },
        limits: { maxUploadBytes: 50 * 1024 * 1024 },
      }),
    }),
  );
  await page.route('**/api/jobs', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ jobs: [], retentionDays: 7 }),
    }),
  );
  await page.route('**/api/recognize', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: jobId }) }),
  );
  await page.route(`**/api/jobs/${jobId}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        finished
          ? { id: jobId, status: 'done', resultUrl: `/api/jobs/${jobId}/score`, warnings: [] }
          : { id: jobId, status: 'running', message: 'Page 1' },
      ),
    }),
  );
  await page.route(`**/api/jobs/${jobId}/score`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/vnd.recordare.musicxml+xml',
      body: createAuthoredScoreXml(title, { measures: 4 }),
    }),
  );
  const health = page.waitForResponse((response) => response.url().endsWith('/api/health'));
  await page.goto('/');
  await health;
  await page.getByText('Library settings and import help', { exact: true }).click();
  await expect(page.locator('.engine-heading strong')).toBeVisible();
  await expect(page.locator('.engine-heading strong')).toHaveText('Audiveris is ready');

  await page.getByLabel('Import score file').setInputFiles({
    name: 'narrowed.png',
    mimeType: 'image/png',
    buffer: Buffer.from('mock image payload'),
  });
  await expect(page.locator('.job-status')).toContainText('Audiveris is reading the score');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Practice and tools', exact: true })).toHaveCount(0);
  finished = true;

  await expect(page.locator('.score-heading h2')).toHaveText(title);
  const sheet = page.locator('.inspector-settings[role="dialog"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('details.review-settings')).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('the single dock launcher announces the dialog and opens at the practice controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  const launcher = page.locator('section.transport').getByRole('button', { name: 'Practice and tools', exact: true });
  await expect(launcher).toHaveCount(1);
  await expect(launcher).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(launcher).toHaveAttribute('aria-controls', 'practice-tools');
  await expect(launcher).not.toHaveAttribute('aria-expanded', /.*/);

  await launcher.click();
  const sheet = page.getByRole('dialog', { name: 'Practice and tools' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('details.measure-group > summary')).toBeInViewport();
  await expect(sheet.locator('details.measure-group')).not.toHaveAttribute('open', '');
  await expect(sheet.locator('details.review-settings')).not.toHaveAttribute('open', '');
  await expect(sheet.locator('details.sound-settings')).not.toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(launcher).toBeFocused();
});

test('a field that was focused but not edited follows outside changes and never writes its old text back', async ({
  page,
}) => {
  await openDemo(page);
  const tempo = page.getByRole('spinbutton', { name: 'Tempo', exact: true });
  const slider = page.getByLabel('Adjust tempo');
  const paperMeta = page.locator('.paper-meta');
  await expect(tempo).toHaveValue('88');

  // Focus the field without typing, then change the tempo from elsewhere while it still has focus.
  await tempo.focus();
  await slider.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, '100');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(tempo).toBeFocused();
  await expect(paperMeta).toContainText('100 BPM');
  await expect(tempo).toHaveValue('100');

  // Leaving the field must not commit the text it showed before the change.
  await tempo.blur();
  await expect(tempo).toHaveValue('100');
  await expect(slider).toHaveValue('100');
  await expect(paperMeta).toContainText('100 BPM');
});

test('a hint that appears on leaving a field does not swallow the click that caused it', async ({ page }) => {
  await openDemo(page);
  await ensureMeasureControls(page);
  const end = page.getByRole('spinbutton', { name: 'Loop end measure' });
  const loop = page.getByRole('button', { name: 'Loop these measures' });
  await expect(loop).toHaveAttribute('aria-pressed', 'false');

  // First Light has 8 measures, so 34 is corrected to 8 when the field loses focus. The hint is inserted
  // above the loop switch; it must not move the switch away between pressing and releasing the mouse.
  await end.click();
  await end.press('ControlOrMeta+a');
  await end.pressSequentially('34');
  await loop.click();

  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  await expect(end).toHaveValue('8');
  await expect(page.locator('#loop-range-error')).toContainText('Changed to 8.');
});
