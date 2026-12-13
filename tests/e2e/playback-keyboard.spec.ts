import { test, expect } from './helpers/test';
import { ensurePlaybackOptions } from './helpers/workspace';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.getByText('Saved to local library', { exact: true })).toBeVisible();
});

test('Space opens and closes focused disclosures without starting playback', async ({ page }) => {
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const exportSummary = page.locator('summary').filter({ hasText: 'Export score and audio' });
  const exportAction = page.getByRole('button', { name: /^MusicXML/ });

  await expect(exportAction).toBeHidden();
  await exportSummary.focus();
  await page.keyboard.press('Space');
  await expect(exportAction).toBeVisible();
  await expect(play).toBeVisible();
  await expect(exportSummary).toBeFocused();

  await page.keyboard.press('Space');
  await expect(exportAction).toBeHidden();
  await expect(play).toBeVisible();
});

test('a held Space toggles playback only once and a new press pauses', async ({ page }) => {
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await page.getByRole('main').focus();

  await page.keyboard.down('Space');
  await expect(pause).toBeVisible();
  // Playwright marks a second keydown before keyup as auto-repeat.
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(pause).toBeVisible();

  await page.keyboard.press('Space');
  await expect(play).toBeVisible();
});

test('holding M or L toggles once per press, while holding an arrow still moves through measures', async ({ page }) => {
  await ensurePlaybackOptions(page);
  await page.getByRole('main').focus();
  const metronome = page.getByRole('button', { name: /Metronome/ });
  // The loop has no switch; the passage bar offers End loop only while a loop is on.
  const endLoop = page.getByRole('button', { name: 'End loop', exact: true });
  const expectOn = {
    m: (on: boolean) => expect(metronome).toHaveAttribute('aria-pressed', String(on)),
    l: (on: boolean) => expect(endLoop).toHaveCount(on ? 1 : 0),
  };
  for (const key of ['m', 'l'] as const) {
    await page.keyboard.down(key);
    await expectOn[key](true);
    await page.keyboard.down(key);
    await page.keyboard.up(key);
    await expectOn[key](true);
    await page.keyboard.press(key);
    await expectOn[key](false);
  }
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('.timeline-labels')).toContainText('Measure 02 / 08');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expect(page.locator('.timeline-labels')).toContainText('Measure 03 / 08');
});
