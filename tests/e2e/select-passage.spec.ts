import { test, expect } from './helpers/test';
import type { Page } from './helpers/test';

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.getByText('Saved to local library', { exact: true })).toBeVisible();
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
}

/**
 * Tap inside a measure. The playhead is a real score position, so walk it there with the transport's own
 * previous/next buttons (visible on desktop and phone), read where the cursor is drawn, and tap just right of it.
 */
async function tapMeasure(page: Page, measure: number) {
  const host = page.locator('.score-render-host');
  const current = async () => Number((await host.getAttribute('data-source-measure')) ?? '1');
  for (let guard = 0; guard < 12 && (await current()) !== measure; guard++) {
    const direction = (await current()) < measure ? 'Next measure' : 'Previous measure';
    await page.getByRole('button', { name: direction, exact: true }).click();
    await page.waitForTimeout(80);
  }
  await expect(host).toHaveAttribute('data-source-measure', String(measure));
  const cursor = host.locator('img[id^="cursorImg"]').first();
  await cursor.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await cursor.boundingBox())!;
  await page.mouse.click(box.x + 22, box.y + box.height / 2);
}

const loopStart = (page: Page) => page.getByRole('spinbutton', { name: 'Loop start measure' });
const loopEnd = (page: Page) => page.getByRole('spinbutton', { name: 'Loop end measure' });

test('two taps on the score choose a passage, keep tempo and mutes, and playback loops it', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Mute Piano · Left hand' }).click();
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('52');
  const tempoBefore = await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).inputValue();

  // Starting playback and then choosing a passage pauses first.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Select passage' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByText('Tap the first measure of your passage.')).toBeVisible();

  await tapMeasure(page, 5);
  await expect(page.getByText(/Starts at measure 5/)).toBeVisible();
  await expect(page.locator('.passage-box.pending')).toHaveCount(1);
  // Nothing is committed after the first tap.
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');

  await tapMeasure(page, 6);
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'true');
  await expect(loopStart(page)).toHaveValue('5');
  await expect(loopEnd(page)).toHaveValue('6');
  await expect(page.getByRole('button', { name: 'Select passage' })).toBeVisible();
  await expect(page.locator('.passage-box.loop')).not.toHaveCount(0);
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue(tempoBefore);
  await expect(page.getByRole('button', { name: 'Mute Piano · Left hand' })).toHaveAttribute('aria-pressed', 'true');

  // Real playback stays between measures 5 and 6.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Playback position' });
  const seen: number[] = [];
  for (let i = 0; i < 24; i++) {
    seen.push(Number(await slider.inputValue()));
    await page.waitForTimeout(250);
  }
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(16 - 0.01);
  expect(Math.max(...seen)).toBeLessThan(24);
  await page.getByRole('button', { name: 'End loop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
});

test('a reversed pair, a single measure and a second range replace each other', async ({ page }) => {
  await openSample(page);
  const select = page.getByRole('button', { name: 'Select passage' });
  await select.click();
  await tapMeasure(page, 6);
  await tapMeasure(page, 3);
  await expect(loopStart(page)).toHaveValue('3');
  await expect(loopEnd(page)).toHaveValue('6');

  await select.click();
  await tapMeasure(page, 2);
  await tapMeasure(page, 2);
  await expect(loopStart(page)).toHaveValue('2');
  await expect(loopEnd(page)).toHaveValue('2');
  await expect(page.locator('.passage-box.loop')).toHaveCount(1);
});

test('cancelling keeps the earlier range, and Escape cancels too', async ({ page }) => {
  await openSample(page);
  const select = page.getByRole('button', { name: 'Select passage' });
  await select.click();
  await tapMeasure(page, 4);
  await tapMeasure(page, 5);
  await expect(loopStart(page)).toHaveValue('4');

  await select.click();
  await tapMeasure(page, 7);
  await page.getByRole('button', { name: 'Cancel selection' }).click();
  await expect(loopStart(page)).toHaveValue('4');
  await expect(loopEnd(page)).toHaveValue('5');
  await expect(page.locator('.passage-box.pending')).toHaveCount(0);

  await select.click();
  await tapMeasure(page, 7);
  await page.keyboard.press('Escape');
  await expect(select).toBeVisible();
  await expect(loopEnd(page)).toHaveValue('5');
});

test('an ordinary tap on the score still seeks, and the numeric fields remain the keyboard route', async ({ page }) => {
  await openSample(page);
  await tapMeasure(page, 5);
  await expect(page.getByText('Measure 05 / 08')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
  await loopStart(page).fill('2');
  await loopEnd(page).fill('3');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await expect(page.getByText('Loop measures 2 to 3')).toBeVisible();
});

test('a pending selection is dropped when another score opens', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Select passage' }).click();
  await tapMeasure(page, 3);
  await expect(page.getByText(/Starts at measure 3/)).toBeVisible();
  await page.getByRole('button', { name: /Try the repeat practice sample/ }).click();
  await expect(page.getByRole('button', { name: 'Select passage' })).toBeVisible();
  await expect(page.locator('.passage-box.pending')).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('select, loop and leave the loop without opening the practice sheet', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Select passage' }).click();
    await tapMeasure(page, 5);
    await tapMeasure(page, 6);
    await expect(page.locator('.passage-box.loop')).not.toHaveCount(0);
    await expect(page.locator('.inspector-settings[role="dialog"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'End loop', exact: true }).click();
    await expect(page.getByRole('button', { name: 'End loop', exact: true })).toHaveCount(0);
  });
});
