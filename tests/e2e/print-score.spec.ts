import { expect, test } from '@playwright/test';
import { createAuthoredScoreXml, ensureScoreOptions } from './helpers/workspace';

test('printing lays out all engraved pages and restores the selected reading mode', async ({ page }) => {
  const xml = createAuthoredScoreXml('Print rehearsal', { measures: 160 });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'print-rehearsal.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  const pages = page.locator('.score-render-host > [data-score-page]');
  await expect(pages.first().locator('svg')).toBeVisible();
  for (const mode of ['scroll', 'page']) {
    await ensureScoreOptions(page);
    await page.locator('#follow-mode').selectOption(mode);
    if (mode === 'page') await expect.poll(() => pages.count()).toBeGreaterThan(1);
    // Drive both sides of the print dialog to inspect the layout even after a cancel.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect.poll(() => pages.count()).toBeGreaterThan(1);
    const bounds = await pages.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y } = node.getBoundingClientRect();
        return { x, y };
      }),
    );
    for (let i = 1; i < bounds.length; i++) {
      expect(Math.abs(bounds[i].x - bounds[0].x)).toBeLessThan(1);
      expect(bounds[i].y).toBeGreaterThan(bounds[i - 1].y);
    }
    await expect(page.locator('.score-view nav')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await ensureScoreOptions(page);
    await expect(page.getByLabel('Follow mode', { exact: true })).toBeVisible();
    await expect(page.locator('#follow-mode')).toHaveValue(mode);
    if (mode === 'scroll') await expect(pages).toHaveCount(1);
    else await expect(page.getByRole('button', { name: 'Next score page' })).toBeVisible();
  }
});
