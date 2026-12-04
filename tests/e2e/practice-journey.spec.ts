import { test, expect } from './helpers/test';
import { ensureMeasureControls, ensurePlaybackOptions, openTempoPresets } from './helpers/workspace';

test('count-in points to the actual loop start before the first note', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  const score = page.locator('.score-render-host');
  await expect(score.locator('svg').first()).toBeVisible();

  await ensureMeasureControls(page);
  await page.getByLabel('Loop start measure', { exact: true }).fill('5');
  await page.getByLabel('Loop end measure', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  const position = page.getByLabel('Playback position', { exact: true });
  await expect(position).toHaveValue('16');
  await expect(score).toHaveAttribute('data-source-measure', '5');

  await openTempoPresets(page);
  await page.getByRole('button', { name: 'Slow to 75% of base tempo' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('66');
  const leftHand = page.getByRole('button', { name: 'Solo Piano · Left hand' });
  await leftHand.click();
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in' }).click();

  // An explicit rewind still goes to the beginning, even with the passage loop on.
  await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();
  await expect(position).toHaveValue('0');
  await page.getByRole('main').focus();
  await page.keyboard.press('Space');

  const countIn = page.locator('.count-in-status');
  await expect(countIn).toContainText('Start at measure 5.');
  await expect(position).toHaveValue('16');
  await expect(score).toHaveAttribute('data-source-measure', '5');
  await page.keyboard.press('Space');
  await expect(countIn).toHaveText('Count-in canceled. Press play to start again.');
  await expect(position).toHaveValue('16');
  await expect(leftHand).toHaveAttribute('aria-pressed', 'true');
});
