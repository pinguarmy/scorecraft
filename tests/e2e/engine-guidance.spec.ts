import { test, expect } from './helpers/test';

const unavailableHealth = {
  ok: true,
  engine: {
    available: false,
    name: 'Audiveris',
    detail:
      'Audiveris is unavailable. Run npm run setup:omr, then npm run doctor, or set AUDIVERIS_BIN to an executable.',
  },
  limits: { maxUploadBytes: 20 * 1024 * 1024 },
};

test('browser source mode keeps Audiveris setup guidance and license navigation', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: unavailableHealth }));
  await page.goto('/');

  await page.locator('details.library-management > summary').click();
  const engine = page.locator('.engine-panel');
  await expect(engine.getByText('Audiveris is not installed', { exact: true })).toBeVisible();
  await engine.getByText('How to enable scan recognition', { exact: true }).click();
  await expect(engine.locator('code')).toHaveText('npm run setup:omr');
  await expect(engine).toContainText('AUDIVERIS_BIN');

  await page.locator('details.about-panel > summary').click();
  const license = page.getByRole('link', { name: 'Read the full license' });
  await expect(license).toHaveAttribute('target', '_blank');
  await expect(license).not.toHaveAttribute('download');

  await page.getByLabel('Import score file').setInputFiles({
    name: 'printed-score.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n'),
  });
  await expect(page.getByRole('alert')).toContainText('npm run setup:omr');
  await expect(page.getByRole('alert')).toContainText('You can still open MusicXML files.');
});
