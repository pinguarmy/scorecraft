import { expect, test } from './helpers/test';

for (const width of [1440, 390]) {
  test(`the stand moves from one import action to a readable score at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const upload = page.getByRole('button', { name: 'Import score', exact: true });
    await expect(upload).toHaveCount(1);
    await expect(upload).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /Try a sample score/ }).click();
    await expect(page.locator('.score-render-host g.vf-measure').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    // The first engraved note and the play button must fit on the opening screen together.
    const note = page.locator('.score-render-host .vf-notehead').first();
    await expect(note).toBeInViewport();
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeInViewport();
    if (width === 390) {
      const box = await note.boundingBox();
      const dock = await page.locator('.transport').boundingBox();
      expect(box!.y + box!.height).toBeLessThan(dock!.y);
    }
    // The measure-number fields fold into the passage bar on the score at every width, so phones reach
    // them without the practice sheet.
    const editRange = page.getByRole('button', { name: 'Edit range', exact: true });
    await expect(page.getByLabel('Loop start measure', { exact: true })).toBeHidden();
    await expect(editRange).toHaveAttribute('aria-expanded', 'false');
    await editRange.click();
    await expect(editRange).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Loop start measure', { exact: true })).toBeVisible();
    if (width === 390) {
      const launcher = page.getByRole('button', { name: 'Practice and tools', exact: true });
      await expect(launcher).toBeInViewport();
      await launcher.click();
      await expect(page.getByRole('dialog', { name: 'Practice and tools' })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Solo Piano · Right hand', exact: true })).toBeVisible();
  });
}
