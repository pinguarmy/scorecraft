import { test, expect } from './helpers/test';

test('a failed import keeps the open score and its practice settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample score' }).first().click();
  await expect(page.locator('.score-heading h2')).toHaveText('First Light · 初光');
  const tempo = page.getByRole('spinbutton', { name: 'Tempo', exact: true });
  await tempo.fill('68');
  await tempo.press('Enter');
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: 'not-a-real-image.png', mimeType: 'image/png', buffer: Buffer.from('not PNG data') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.score-heading h2')).toHaveText('First Light · 初光');
  await expect(tempo).toHaveValue('68');
  await expect(page.locator('.original-preview')).toHaveCount(0);
});
